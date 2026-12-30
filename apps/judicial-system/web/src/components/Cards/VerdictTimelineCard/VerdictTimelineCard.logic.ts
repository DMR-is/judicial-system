import format from 'date-fns/format'
import isValid from 'date-fns/isValid'
import parse from 'date-fns/parse'

import {
  canDefendantAppealVerdict,
  isAcquittedOnVerdictInEffect,
  isAppealVerdictInEffect,
  isCompletedCase,
  isPublicProsecutionOfficeUser,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { CaseIndictmentRulingDecision } from '@judicial/judicial-system-web/src/graphql/schema'
import { validate } from '@judicial/judicial-system-web/src/utils/validate'

// Whether the public prosecution office may register a verdict appeal for this
// defendant - one that reached it outside the system, by letter or email. The
// same conditions that used to show the office's appeal date picker: a verdict
// the defendant can appeal, not yet appealed, and a defendant still in the
// office's hands. The deadline is deliberately not among them; registering a
// late appeal is allowed and confirmed on the page instead. The backend
// enforces what it can again.
export const canRegisterVerdictAppeal = (
  workingCase: WorkingCase,
  defendant: Defendant,
  user: User | undefined,
): boolean =>
  isPublicProsecutionOfficeUser(user) &&
  isCompletedCase(workingCase.state) &&
  workingCase.indictmentRulingDecision ===
    CaseIndictmentRulingDecision.RULING &&
  canDefendantAppealVerdict(defendant.verdict) &&
  !defendant.verdict?.appealDate &&
  !defendant.isSentToPrisonAdmin &&
  !defendant.isClosedWithoutEnforcement

// Whether the public prosecution office may withdraw the defendant's verdict
// appeal from the card. Only the office: a public prosecution prosecutor
// reaches this card too, once a verdict appeal stands, but the defendant's
// appeal is not theirs to withdraw and the prosecution's own is withdrawn by
// changing the review decision - the backend refuses it through the transition
// route, where it would leave the decision standing at appeal.
//
// An appeal that exists as an appeal case can only be withdrawn on it, and that
// path is closed while verdict appeals are hidden, so the action is not offered
// then rather than offered to fail.
export const canWithdrawVerdictAppeal = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Defendant,
  user: User | undefined,
  isVerdictAppealRegistrationEnabled: boolean,
): boolean =>
  isPublicProsecutionOfficeUser(user) &&
  Boolean(defendant.verdict?.appealDate) &&
  (isVerdictAppealRegistrationEnabled || !workingCase.verdictAppealCase?.id)

// Whether the defendant's stance on the verdict may be set from the card. The
// stance is registered by the public prosecution office. A public prosecution
// prosecutor reaches this card too, once a verdict appeal stands, but the
// backend refuses the update from them, so the choice is shown but not offered.
export const canSetDefendantVerdictStance = (user: User | undefined): boolean =>
  isPublicProsecutionOfficeUser(user)

// The deadline runs until the end of its last day, and the appeal date is date
// only, so an appeal on the last day itself is still timely.
export const isAfterVerdictAppealDeadline = (
  defendant: Defendant,
  date: Date,
): boolean => {
  const { verdictAppealDeadline } = defendant

  if (!verdictAppealDeadline) {
    return false
  }

  return date.getTime() > new Date(verdictAppealDeadline).getTime()
}

// The appeal bullet names the defender who filed the appeal when the public
// prosecution office registered it on their letter: the name, marked as the
// defender, in parentheses after the date.
export const withAppealDefender = (
  text: string,
  appealDefenderName?: string | null,
): string =>
  appealDefenderName ? `${text} (${appealDefenderName} verjandi)` : text

// Whether the court of appeals verdict, rather than the district court verdict,
// counts for the defendant: the verdict appeal is completed and the defendant
// is party to it. A co-defendant who did not appeal, and was not appealed
// against, keeps the district court verdict.
export const isAppealVerdictInEffectForDefendant = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<Defendant, 'id'>,
): boolean =>
  isAppealVerdictInEffect(workingCase.verdictAppealCase, defendant.id)

// The public prosecution office's record of an acquittal on the verdict that
// counts for the defendant in the working case.
export const isAcquittedByPublicProsecutionOffice = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<Defendant, 'id' | 'verdict' | 'appealVerdicts'>,
): boolean =>
  isAcquittedOnVerdictInEffect({
    verdictAppealCase: workingCase.verdictAppealCase,
    defendantId: defendant.id,
    isDistrictVerdictAcquitted:
      defendant.verdict?.isAcquittedByPublicProsecutionOffice,
    isAppealVerdictAcquitted:
      defendant.appealVerdicts?.[0]?.isAcquittedByPublicProsecutionOffice,
  })

// Whether the public prosecution office has marked the court of appeals verdict
// on the defendant as appealed to the supreme court.
export const isAppealedToSupremeCourt = (
  defendant: Pick<Defendant, 'appealVerdicts'>,
): boolean => Boolean(defendant.appealVerdicts?.[0]?.appealDate)

// Whether the office may register or remove an appeal of the court of appeals
// verdict to the supreme court. Only where that verdict is the one that counts
// for the defendant. An appeal is not registered on a verdict that has been
// sent for enforcement or closed without it, but one already registered can
// always be removed.
export const canUpdateSupremeCourtAppeal = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<
    Defendant,
    | 'id'
    | 'appealVerdicts'
    | 'isSentToPrisonAdmin'
    | 'isClosedWithoutEnforcement'
  >,
): boolean =>
  isAppealVerdictInEffectForDefendant(workingCase, defendant) &&
  (isAppealedToSupremeCourt(defendant) ||
    (!defendant.isSentToPrisonAdmin && !defendant.isClosedWithoutEnforcement))

const TYPED_DATE_FORMAT = 'dd.MM.yyyy'

// The date the office typed for an appeal to the supreme court. Undefined
// until it is a complete date that exists and is not after today.
export const parseSupremeCourtAppealDate = (
  value: string,
  now: Date,
): Date | undefined => {
  if (!validate([[value, ['date-of-birth']]]).isValid) {
    return undefined
  }

  const date = parse(value, TYPED_DATE_FORMAT, now)

  if (!isValid(date) || format(date, TYPED_DATE_FORMAT) !== value) {
    return undefined
  }

  return date > now ? undefined : date
}
