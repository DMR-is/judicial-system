import { formatDate } from '@judicial/judicial-system/formatters'
import type {
  AppealCase,
  CivilClaimant,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { getAppealStatementStatusItem } from './appealStatementDeadlineItem.logic'
import { getProsecutionVerdictAppealItem } from './prosecutionVerdictAppeal.logic'
import type { VerdictTimelineItem } from './VerdictTimelineBody'

interface SpokespersonVerdictTimeline {
  defendantId: string
  // The date the defendant appealed, when they did. The card says nothing else
  // about the defendant's verdict.
  appealDate?: string | null
  verdictAppealCase?: Pick<
    AppealCase,
    'appealState' | 'appealEventLogs' | 'statementDeadlines'
  > | null
  // The civil claimants the viewing spokesperson the court of appeals has
  // appointed or confirmed represents.
  civilClaimants: Pick<CivilClaimant, 'id' | 'name'>[]
}

/**
 * Names the civil claimant a line is about. A card names them when the
 * spokesperson represents more than one, or when the line sits beside the
 * defendant's own statement line on a defender's card. A claimant without a
 * name is still told apart from the defendant's line.
 */
export const withCivilClaimantName = (
  text: string,
  civilClaimant: Pick<CivilClaimant, 'name'>,
  shouldName: boolean,
): string =>
  shouldName ? `${text} – ${civilClaimant.name || 'Kröfuhafi'}` : text

/**
 * Where each civil claimant the appeal spokesperson represents stands with its
 * greinargerð: the deadline, or the sent date once filed. The claimant's
 * statement concerns the whole appeal, so the same lines go on every
 * defendant's card.
 */
export const getCivilClaimantStatementItems = (
  verdictAppealCase:
    | Pick<AppealCase, 'appealState' | 'appealEventLogs' | 'statementDeadlines'>
    | null
    | undefined,
  civilClaimants: Pick<CivilClaimant, 'id' | 'name'>[],
  shouldName: boolean,
): VerdictTimelineItem[] =>
  civilClaimants.flatMap((civilClaimant) => {
    const statementItem = getAppealStatementStatusItem(verdictAppealCase, {
      civilClaimantId: civilClaimant.id,
    })

    return statementItem
      ? [
          {
            ...statementItem,
            text: withCivilClaimantName(
              statementItem.text,
              civilClaimant,
              shouldName,
            ),
          },
        ]
      : []
  })

/**
 * The bullets a civil claimant's appeal spokesperson sees on one defendant's
 * verdict card: who appealed, and where each claimant they represent stands
 * with its greinargerð. The claimant's deadline concerns the whole appeal, so
 * it repeats on every defendant's card. Service details stay with the defence
 * and the prosecution.
 */
export const getSpokespersonVerdictTimelineItems = ({
  defendantId,
  appealDate,
  verdictAppealCase,
  civilClaimants,
}: SpokespersonVerdictTimeline): VerdictTimelineItem[] => {
  const items: VerdictTimelineItem[] = []

  // In plain text, as on the prosecution's and the court of appeals' cards:
  // for a spokesperson the appeal is information, not their client's action.
  if (appealDate) {
    items.push({ text: `Dómfelldi áfrýjaði ${formatDate(appealDate)}` })
  }

  const prosecutionAppealItem = getProsecutionVerdictAppealItem(
    verdictAppealCase,
    defendantId,
  )

  if (prosecutionAppealItem) {
    items.push(prosecutionAppealItem)
  }

  items.push(
    ...getCivilClaimantStatementItems(
      verdictAppealCase,
      civilClaimants,
      civilClaimants.length > 1,
    ),
  )

  return items
}
