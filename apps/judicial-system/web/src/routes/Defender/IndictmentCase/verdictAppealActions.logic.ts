import { normalizeAndFormatNationalId } from '@judicial/judicial-system/formatters'
import type { AppealStatementParty } from '@judicial/judicial-system/types'
import {
  canDefendantAppealVerdict,
  findAppealStatementDeadline,
  getPendingVerdictAppealWithdrawalRequest,
  hasFiledAppealStatement,
  isCompletedCase,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  CivilClaimant,
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  CaseIndictmentRulingDecision,
  VerdictAppealDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { getDefenceUserAppealConfirmedPartyIds } from '@judicial/judicial-system-web/src/utils/utils'

export type VerdictAppealAction = 'APPEAL' | 'ACCEPT' | 'REQUEST_WITHDRAWAL'

// A defender acts on the verdict of one specific defendant, and only one they
// have been confirmed as the defender of. This is the same test the backend
// applies (Defendant.isConfirmedDefenderOfDefendant).
export const isConfirmedDefenderOf = (
  user: User | undefined,
  defendant: Defendant,
): boolean =>
  Boolean(
    defendant.isDefenderChoiceConfirmed &&
      defendant.defenderNationalId &&
      normalizeAndFormatNationalId(user?.nationalId).includes(
        defendant.defenderNationalId,
      ),
  )

// Landsréttur confirmation for this defendant — required to file a verdict-
// appeal greinargerð. Distinct from district confirmation, which is enough to
// appeal, or to ask that the appeal be withdrawn.
export const isConfirmedAppealDefenderOf = (
  user: User | undefined,
  defendant: Defendant,
): boolean =>
  Boolean(
    defendant.isAppealDefenderConfirmed &&
      !defendant.isAppealDefenderWaived &&
      defendant.appealDefenderNationalId &&
      normalizeAndFormatNationalId(user?.nationalId).includes(
        defendant.appealDefenderNationalId,
      ),
  )

// Whether this defender may file a verdict appeal for this defendant right now.
// The backend enforces every one of these again; this only decides what to
// offer.
export const canDefenderAppealVerdictOf = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
): boolean =>
  isConfirmedDefenderOf(user, defendant) &&
  isCompletedCase(workingCase.state) &&
  workingCase.indictmentRulingDecision ===
    CaseIndictmentRulingDecision.RULING &&
  canDefendantAppealVerdict(defendant.verdict) &&
  !defendant.isVerdictAppealDeadlineExpired &&
  !defendant.verdict?.appealDate

// Whether this defender may ask the public prosecution office to withdraw the
// verdict appeal of this defendant. The appeal is the office's to withdraw, so
// asking is all the defence does - either defender of the defendant, the
// district court's or the court of appeals', and whether the appeal was filed
// here or registered by the office on a letter. verdict.appealDate is the
// per-defendant mirror of a standing appeal, the appeal case is what the
// request is recorded on, and a request already waiting on the office is not
// sent again.
export const canDefenderRequestVerdictAppealWithdrawalOf = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
): boolean =>
  (isConfirmedDefenderOf(user, defendant) ||
    isConfirmedAppealDefenderOf(user, defendant)) &&
  Boolean(defendant.verdict?.appealDate) &&
  Boolean(workingCase.verdictAppealCase?.id) &&
  isVerdictAppealOpen(workingCase.verdictAppealCase) &&
  !getPendingVerdictAppealWithdrawalRequest(
    workingCase.verdictAppealCase?.appealEventLogs,
    defendant.id,
  )

// Whether this defender may register that the defendant accepts the verdict:
// whenever they could still appeal it, and it is not accepted already.
export const canDefenderAcceptVerdictOf = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
): boolean =>
  canDefenderAppealVerdictOf(workingCase, defendant, user) &&
  defendant.verdict?.appealDecision !== VerdictAppealDecision.ACCEPT

// The actions the defendant's verdict timeline card offers this user, in menu
// order. For a filed appeal the defender can only ask that it be withdrawn,
// once; otherwise the defender may appeal, accept, or both. Nothing is offered
// while the feature is hidden.
// Statement filing is separate (canDefenderFileVerdictStatementOf).
export const getVerdictAppealActions = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
  isFeatureEnabled: boolean,
): VerdictAppealAction[] => {
  if (!isFeatureEnabled) {
    return []
  }

  if (
    canDefenderRequestVerdictAppealWithdrawalOf(workingCase, defendant, user)
  ) {
    return ['REQUEST_WITHDRAWAL']
  }

  const actions: VerdictAppealAction[] = []

  if (canDefenderAppealVerdictOf(workingCase, defendant, user)) {
    actions.push('APPEAL')
  }

  if (canDefenderAcceptVerdictOf(workingCase, defendant, user)) {
    actions.push('ACCEPT')
  }

  return actions
}

// Whether the verdict appeal is still open for defence actions (not completed
// or withdrawn). Shared by statement CTA visibility and timeline card logic.
export const isVerdictAppealOpen = (
  appeal:
    | Pick<NonNullable<WorkingCase['verdictAppealCase']>, 'appealState'>
    | null
    | undefined,
): boolean =>
  Boolean(
    appeal &&
      appeal.appealState !== AppealCaseState.COMPLETED &&
      appeal.appealState !== AppealCaseState.WITHDRAWN,
  )

// Whether a greinargerð may still be filed for this party on the verdict
// appeal: the appeal is open, the court of appeals has set the party a
// deadline (expired is fine — late filing is allowed), and nothing has been
// filed for the party yet.
const canFileVerdictStatementFor = (
  appeal: WorkingCase['verdictAppealCase'],
  party: AppealStatementParty,
): boolean => {
  if (!isVerdictAppealOpen(appeal)) {
    return false
  }

  const statementDeadline = findAppealStatementDeadline(
    appeal?.statementDeadlines,
    party,
  )

  if (!statementDeadline?.deadline) {
    return false
  }

  return !hasFiledAppealStatement(appeal?.appealEventLogs, party)
}

// Whether this appeal-confirmed defender may upload a greinargerð for this
// defendant on the open verdict appeal.
export const canDefenderFileVerdictStatementOf = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
): boolean =>
  isConfirmedAppealDefenderOf(user, defendant) &&
  canFileVerdictStatementFor(workingCase.verdictAppealCase, {
    defendantId: defendant.id,
  })

// The civil claimants this user is the spokesperson of in the verdict appeal:
// appointed (réttargæslumaður) or confirmed (lögmaður) by the court of appeals.
// A district court appointment alone tells them nothing about the appeal.
export const getAppealSpokespersonCivilClaimants = (
  workingCase: WorkingCase,
  user: User | undefined,
): CivilClaimant[] => {
  const civilClaimantIds = getDefenceUserAppealConfirmedPartyIds(
    workingCase,
    user,
  ).map((party) => party.civilClaimantId)

  return (
    workingCase.civilClaimants?.filter((civilClaimant) =>
      civilClaimantIds.includes(civilClaimant.id),
    ) ?? []
  )
}

// Whether the appeal spokesperson may upload a greinargerð for this civil
// claimant on the open verdict appeal.
export const canSpokespersonFileVerdictStatementOf = (
  workingCase: WorkingCase,
  civilClaimant: Pick<CivilClaimant, 'id'>,
): boolean =>
  canFileVerdictStatementFor(workingCase.verdictAppealCase, {
    civilClaimantId: civilClaimant.id,
  })
