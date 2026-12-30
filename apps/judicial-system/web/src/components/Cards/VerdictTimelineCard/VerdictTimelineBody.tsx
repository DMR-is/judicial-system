import type { FC, PropsWithChildren } from 'react'

import { Box, Text } from '@judicial/island-ui/core'
import { theme } from '@judicial/island-ui/theme'
import ExpandingList from '@judicial/judicial-system-web/src/components/Motion/ExpandingList'
import FadeSwap from '@judicial/judicial-system-web/src/components/Motion/FadeSwap'

import { getVerdictTimelineItemKey } from './VerdictTimelineBody.logic'

export type VerdictTimelineItemTone = 'default' | 'critical'

export interface VerdictTimelineItem {
  // Names a bullet whose text changes while it stays the same bullet, such as
  // the defendant's stance. Its new text then fades in where the old one was,
  // rather than one bullet closing while another opens.
  id?: string
  text: string
  tone?: VerdictTimelineItemTone
}

// The gap between the rows of the body, which the list has to be told so an
// opening or closing bullet can cancel it.
const ROW_GAP = 2

interface Props {
  // The line above the bullets. Left out by cards that title themselves, such
  // as the public prosecution reviewer's.
  eyebrow?: string
  items: VerdictTimelineItem[]
}

/**
 * The read-only body of a verdict timeline card: an eyebrow above a bullet
 * list. Shared by the public prosecution office card, which fills the eyebrow
 * with the kind of ruling and adds date pickers below the list, and the defence
 * card, which fills it with the defendant name and adds nothing.
 *
 * The bullets are an ExpandingList, so a newly registered date visibly lands
 * in the list - whether it is appended or takes the place of another item, as
 * the appeal bullet does the stance bullet - and the card keeps its height or
 * changes it smoothly. An item with an id that changes its text swaps it in
 * place instead.
 */
const VerdictTimelineBody: FC<PropsWithChildren<Props>> = (props) => {
  const { eyebrow, items, children } = props

  return (
    <Box
      display="flex"
      flexDirection="column"
      rowGap={ROW_GAP}
      background="blue100"
      borderRadius="large"
    >
      {eyebrow && <Text variant="eyebrow">{eyebrow}</Text>}
      <ExpandingList
        items={items}
        getKey={getVerdictTimelineItemKey}
        gap={theme.spacing[ROW_GAP]}
        hasContentBefore={Boolean(eyebrow)}
        hasContentAfter={Boolean(children)}
        renderItem={(item) => {
          const bullet = (
            <Text color={item.tone === 'critical' ? 'red600' : undefined}>
              {`• ${item.text}`}
            </Text>
          )

          return item.id ? (
            <FadeSwap swapKey={item.text}>{bullet}</FadeSwap>
          ) : (
            bullet
          )
        }}
      />
      {children}
    </Box>
  )
}

export default VerdictTimelineBody
