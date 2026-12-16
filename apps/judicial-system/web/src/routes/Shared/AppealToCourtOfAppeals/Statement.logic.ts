import {
  findAppealStatementDeadline,
  hasFiledAppealStatement,
  isPublicProsecutionUser,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { canProsecutorFileVerdictStatement } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/prosecutionVerdictAppealStatement.logic'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  canDefenderFileVerdictStatementOf,
  isVerdictAppealOpen,
} from '@judicial/judicial-system-web/src/routes/Defender/IndictmentCase/verdictAppealActions.logic'
import {
  type DefenceUserPartyIds,
  getDefenceUserAppealConfirmedPartyIds,
  getVerdictAppealStatementParty,
} from '@judicial/judicial-system-web/src/utils/utils'

export const resolveVerdictAppealParty = (
  workingCase: WorkingCase,
  user: User | undefined,
  query: {
    defendantId?: string | string[]
    civilClaimantId?: string | string[]
  },
): DefenceUserPartyIds => {
  const queryDefendantId = Array.isArray(query.defendantId)
    ? query.defendantId[0]
    : query.defendantId
  const queryCivilClaimantId = Array.isArray(query.civilClaimantId)
    ? query.civilClaimantId[0]
    : query.civilClaimantId

  const appealParties = getDefenceUserAppealConfirmedPartyIds(workingCase, user)

  // An explicit party query that does not match an appeal-confirmed party
  // fails closed — never remap to another client.
  if (queryDefendantId) {
    return (
      appealParties.find((party) => party.defendantId === queryDefendantId) ??
      {}
    )
  }

  if (queryCivilClaimantId) {
    return (
      appealParties.find(
        (party) => party.civilClaimantId === queryCivilClaimantId,
      ) ?? {}
    )
  }

  // No party query: pick among appeal-confirmed parties by earliest deadline.
  // Do not fall back to getDefenceUserPartyIds (district-or-appeal).
  return getVerdictAppealStatementParty(workingCase, user) ?? {}
}

export const canAccessVerdictAppealStatementPage = (
  workingCase: WorkingCase,
  user: User | undefined,
  party: DefenceUserPartyIds,
): boolean => {
  // The prosecution's statement is case-level and names no party.
  if (isPublicProsecutionUser(user)) {
    return canProsecutorFileVerdictStatement(workingCase, user)
  }

  const appeal = workingCase.verdictAppealCase

  if (!isVerdictAppealOpen(appeal)) {
    return false
  }

  if (party.defendantId) {
    const defendant = workingCase.defendants?.find(
      (entry) => entry.id === party.defendantId,
    )

    return Boolean(
      defendant &&
        canDefenderFileVerdictStatementOf(workingCase, defendant, user),
    )
  }

  if (party.civilClaimantId) {
    const isAppealConfirmedSpokesperson = getDefenceUserAppealConfirmedPartyIds(
      workingCase,
      user,
    ).some(
      (confirmedParty) =>
        confirmedParty.civilClaimantId === party.civilClaimantId,
    )

    if (!isAppealConfirmedSpokesperson) {
      return false
    }

    const statementDeadline = findAppealStatementDeadline(
      appeal?.statementDeadlines,
      party,
    )

    // An expired deadline still allows access — late filing is accepted.
    if (!statementDeadline?.deadline) {
      return false
    }

    return !hasFiledAppealStatement(appeal?.appealEventLogs, party)
  }

  return false
}
