import { formatDate } from '@judicial/judicial-system/formatters'
import { getPendingVerdictAppealWithdrawalRequest } from '@judicial/judicial-system/types'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'

import type { VerdictTimelineItem } from './VerdictTimelineBody'

/**
 * The bullet that tells when the defence asked the public prosecution office
 * to withdraw the defendant's verdict appeal. Shown on the defender's card and
 * on the office's, which is the one that acts on it.
 *
 * The request belongs to the appeal it was made on: the bullet goes with the
 * appeal when the office withdraws it, and an appeal filed afterwards starts
 * without one.
 */
export const getVerdictAppealWithdrawalRequestItem = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): VerdictTimelineItem | undefined => {
  const request = getPendingVerdictAppealWithdrawalRequest(
    verdictAppealCase?.appealEventLogs,
    defendantId,
  )

  if (!request?.created) {
    return undefined
  }

  return { text: `Beiðni um afturköllun send ${formatDate(request.created)}` }
}
