import type { FC } from 'react'

import BlueBox from '@island.is/judicial-system-web/src/components/BlueBox/BlueBox'
import ContextMenuCard from '@island.is/judicial-system-web/src/components/Cards/ContextMenuCard/ContextMenuCard'
import type { ContextMenuItem } from '@island.is/judicial-system-web/src/components/ContextMenu/ContextMenu'
import SectionHeading from '@island.is/judicial-system-web/src/components/SectionHeading/SectionHeading'
import type {
  AppealCase,
  CivilClaimant,
  Defendant,
} from '@island.is/judicial-system-web/src/graphql/schema'

import { getSpokespersonVerdictTimelineItems } from './SpokespersonVerdictTimelineCard.logic'
import VerdictTimelineBody from './VerdictTimelineBody'

interface Props {
  defendant: Pick<Defendant, 'id' | 'name' | 'verdict'>
  verdictAppealCase?: Pick<
    AppealCase,
    'appealState' | 'appealEventLogs' | 'statementDeadlines'
  > | null
  civilClaimants: Pick<CivilClaimant, 'id' | 'name'>[]
  // One statement action per civil claimant that may still file one.
  contextMenuItems?: ContextMenuItem[]
}

/**
 * The appeal spokesperson's view of one defendant's verdict appeal: who
 * appealed, and the greinargerð status of each civil claimant they represent.
 * Laid out like the defender's card, so both tell the appeal the same way.
 */
const SpokespersonVerdictTimelineCard: FC<Props> = (props) => {
  const { defendant, verdictAppealCase, civilClaimants, contextMenuItems } =
    props

  const body = (
    <VerdictTimelineBody
      eyebrow={defendant.name ?? ''}
      items={getSpokespersonVerdictTimelineItems({
        defendantId: defendant.id,
        appealDate: defendant.verdict?.appealDate,
        verdictAppealCase,
        civilClaimants,
      })}
    />
  )

  if (contextMenuItems && contextMenuItems.length > 0) {
    return (
      <ContextMenuCard
        title={<SectionHeading title="Dómur" heading="h4" marginBottom={0} />}
        contextMenuItems={contextMenuItems}
        menuLabel={`Valmynd fyrir áfrýjun dóms ${defendant.name ?? ''}`.trim()}
      >
        {body}
      </ContextMenuCard>
    )
  }

  return (
    <BlueBox>
      <SectionHeading title="Dómur" heading="h4" marginBottom={2} />
      {body}
    </BlueBox>
  )
}

export default SpokespersonVerdictTimelineCard
