import { formatDate } from '@judicial/judicial-system/formatters'
import {
  getStandingVerdictAppealEvents,
  getVerdictAppellantSide,
} from '@judicial/judicial-system/types'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'

import type { VerdictTimelineItem } from './VerdictTimelineBody'

/**
 * The date the prosecution appealed the verdict regarding one defendant, or
 * undefined when it has not - or withdrew again.
 *
 * A verdict appeal has two independent sides per defendant: the defence side is
 * the defendant appealing, the prosecution side is the public prosecution
 * reviewer appealing the verdict regarding them. Only the prosecution side is
 * read here, off the standing appeals the shared rule gives.
 *
 * The event's own timestamp is the appeal date: for the prosecution the review
 * decision is the appeal, so the moment it was registered is when it was filed.
 * A defence appeal, which may be registered long after the letter arrived, has
 * its filing date typed in separately on the verdict.
 */
export const getProsecutionVerdictAppealDate = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): string | undefined =>
  getStandingVerdictAppealEvents(verdictAppealCase?.appealEventLogs).find(
    (eventLog) =>
      eventLog.defendantId === defendantId &&
      getVerdictAppellantSide(eventLog.userRole) === 'PROSECUTION',
  )?.created ?? undefined

/**
 * The bullet every card shows once the prosecution has appealed a defendant's
 * verdict - the reviewer's own overview, the public prosecution office's and
 * the defence's - so the three tell the same story in the same words.
 */
export const getProsecutionVerdictAppealItem = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): VerdictTimelineItem | undefined => {
  const appealDate = getProsecutionVerdictAppealDate(
    verdictAppealCase,
    defendantId,
  )

  return appealDate
    ? { text: `Ákæruvaldið áfrýjaði ${formatDate(appealDate)}` }
    : undefined
}
