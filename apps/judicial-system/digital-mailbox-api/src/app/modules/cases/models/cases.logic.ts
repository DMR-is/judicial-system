import {
  AppealCaseState,
  isCompletedCase,
  isStandingVerdictAppellant,
} from '@judicial/judicial-system/types'

import { InternalCasesResponse } from './internal/internalCases.response'
import { latestMailboxAppealSummonsService } from './utils/latestMailboxAppealSummonsService'

const finishedAppealStates = [
  AppealCaseState.COMPLETED,
  AppealCaseState.WITHDRAWN,
]

// A case the district court has concluded is back in progress for the
// defendant once an appeal summons to the Court of Appeals has reached their
// mailbox, and stays so until the appeal is completed or withdrawn. An appeal
// the defendant has not been summoned to - not yet sent, or a co-defendant's -
// leaves their case completed, and so does one that no longer stands for them:
// with neither their own appeal nor the prosecution's against them standing,
// the case is concluded for them even while a co-defendant's appeal goes on.
export const isCaseCompletedForDefendant = (
  item: Pick<
    InternalCasesResponse,
    'state' | 'defendants' | 'verdictAppealCase'
  >,
): boolean => {
  if (!isCompletedCase(item.state)) {
    return false
  }

  const appealState = item.verdictAppealCase?.appealState

  if (!appealState || finishedAppealStates.includes(appealState)) {
    return true
  }

  const appealEventLogs = item.verdictAppealCase?.appealEventLogs
  const defendantIds = (item.defendants ?? []).map((defendant) => defendant.id)
  const summonsService = latestMailboxAppealSummonsService(
    item,
    (service) =>
      Boolean(service.defendantId) &&
      defendantIds.includes(service.defendantId) &&
      isStandingVerdictAppellant(appealEventLogs, service.defendantId ?? ''),
  )

  return !summonsService
}
