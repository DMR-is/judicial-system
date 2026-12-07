import { formatDate } from '@judicial/judicial-system/formatters'
import {
  findAppealStatementDeadline,
  findFiledAppealStatementEvent,
  hasFiledAppealStatement,
  isPublicProsecutionUser,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  AppealCase,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { isVerdictAppealOpen } from '@judicial/judicial-system-web/src/routes/Defender/IndictmentCase/verdictAppealActions.logic'

import { getOpenAppealStatementDeadlineItem } from './appealStatementDeadlineItem.logic'
import type { VerdictTimelineItem } from './VerdictTimelineBody'

// The prosecution files one statement for the whole verdict appeal, so its
// deadline and filing carry no defendant or civil claimant.
const prosecutionParty = {}

/**
 * The prosecution's statement line while the verdict appeal is open: the sent
 * date once the statement has been filed, otherwise its deadline. Completed /
 * withdrawn appeals leave it off the card.
 */
export const getProsecutionStatementStatusItem = (
  verdictAppealCase:
    | Pick<AppealCase, 'appealState' | 'statementDeadlines' | 'appealEventLogs'>
    | null
    | undefined,
): VerdictTimelineItem | undefined => {
  if (!isVerdictAppealOpen(verdictAppealCase)) {
    return undefined
  }

  const statementEvent = findFiledAppealStatementEvent(
    verdictAppealCase?.appealEventLogs,
    prosecutionParty,
  )

  if (statementEvent) {
    // Filed status does not require a portal deadline — Landsréttur can
    // record a statement received outside the system.
    const sentDate = formatDate(statementEvent.created)

    return {
      text: sentDate ? `Greinargerð send ${sentDate}` : 'Greinargerð send',
    }
  }

  return getOpenAppealStatementDeadlineItem(verdictAppealCase, prosecutionParty)
}

/**
 * Whether the user may send the prosecution's statement on the verdict appeal:
 * the public prosecution prosecutor reviewing the case or arguing its appeal,
 * once the Court of Appeals has given the prosecution a deadline and until the
 * statement has been filed. An expired deadline still allows filing — the
 * court may accept a late statement.
 */
export const canProsecutorFileVerdictStatement = (
  workingCase: Pick<
    WorkingCase,
    'verdictAppealCase' | 'indictmentReviewer' | 'appealProsecutor'
  >,
  user: User | undefined,
): boolean => {
  const appeal = workingCase.verdictAppealCase

  if (!user || !isPublicProsecutionUser(user) || !isVerdictAppealOpen(appeal)) {
    return false
  }

  const isCaseProsecutor =
    workingCase.indictmentReviewer?.id === user.id ||
    workingCase.appealProsecutor?.id === user.id

  if (!isCaseProsecutor) {
    return false
  }

  if (
    !findAppealStatementDeadline(appeal?.statementDeadlines, prosecutionParty)
      ?.deadline
  ) {
    return false
  }

  return !hasFiledAppealStatement(appeal?.appealEventLogs, prosecutionParty)
}
