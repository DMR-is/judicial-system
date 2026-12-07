import { formatDate } from '@island.is/judicial-system/formatters'
import type {
  AppealCase,
  CivilClaimant,
} from '@island.is/judicial-system-web/src/graphql/schema'

import { getAppealStatementStatusItem } from './appealStatementDeadlineItem.logic'
import { getProsecutionVerdictAppealItem } from './prosecutionVerdictAppeal.logic'
import type { VerdictTimelineItem } from './VerdictTimelineBody'

interface SpokespersonVerdictTimeline {
  defendantId: string
  // The date the defendant appealed, when they did. A spokesperson is told
  // nothing else about the defendant's verdict.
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
 * Names the civil claimant a line is about, but only when the spokesperson
 * represents more than one: with a single claimant the line is unambiguous.
 */
export const withCivilClaimantName = (
  text: string,
  civilClaimant: Pick<CivilClaimant, 'name'>,
  civilClaimantCount: number,
): string =>
  civilClaimantCount > 1 && civilClaimant.name
    ? `${text} – ${civilClaimant.name}`
    : text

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

  if (appealDate) {
    items.push({
      text: `Dómfelldi áfrýjaði ${formatDate(appealDate)}`,
      tone: 'critical',
    })
  }

  const prosecutionAppealItem = getProsecutionVerdictAppealItem(
    verdictAppealCase,
    defendantId,
  )

  if (prosecutionAppealItem) {
    items.push(prosecutionAppealItem)
  }

  for (const civilClaimant of civilClaimants) {
    const statementItem = getAppealStatementStatusItem(verdictAppealCase, {
      civilClaimantId: civilClaimant.id,
    })

    if (statementItem) {
      items.push({
        ...statementItem,
        text: withCivilClaimantName(
          statementItem.text,
          civilClaimant,
          civilClaimants.length,
        ),
      })
    }
  }

  return items
}
