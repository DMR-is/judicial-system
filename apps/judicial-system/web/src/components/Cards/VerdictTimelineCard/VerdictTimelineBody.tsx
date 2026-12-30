import type { FC, PropsWithChildren } from 'react'
import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'

import { Box, Text } from '@judicial/island-ui/core'
import { theme } from '@judicial/island-ui/theme'
import FadeSwap from '@judicial/judicial-system-web/src/components/Motion/FadeSwap'

import {
  getEnteringItemStaggerIndices,
  getVerdictTimelineItemKey,
} from './VerdictTimelineBody.logic'

export type VerdictTimelineItemTone = 'default' | 'critical'

export interface VerdictTimelineItem {
  // Names a bullet whose text changes while it stays the same bullet, such as
  // the defendant's stance. Its new text then fades in where the old one was,
  // rather than one bullet closing while another opens.
  id?: string
  text: string
  tone?: VerdictTimelineItemTone
}

// Which of the body's row gaps a line closes while it has no height.
type CancelledGap = 'above' | 'below' | 'none'

// A line of no height still holds a row gap. A negative margin cancels that
// gap, so the card's height changes smoothly as a line opens or closes and does
// not jump when the line is mounted or unmounted. The gap depends on what the
// line sits next to:
// - above: something is above the line, so it closes up towards that.
// - below: the line is first in the body, where a negative top margin would
//   pull it out over the top edge, so what is below closes up towards it.
// - none: the line is alone in the body and there is no gap.
// The margin has to match the rowGap of the body, which is a flex column
// because a grid track does not give a negative margin back.
const getHiddenLine = (cancelledGap: CancelledGap) => ({
  opacity: 0,
  height: 0,
  marginTop: cancelledGap === 'above' ? -theme.spacing[2] : 0,
  marginBottom: cancelledGap === 'below' ? -theme.spacing[2] : 0,
})

const shownLine = { opacity: 1, height: 'auto', marginTop: 0, marginBottom: 0 }

const getCancelledGap = (
  hasContentAbove: boolean,
  hasContentBelow: boolean,
): CancelledGap => {
  if (hasContentAbove) {
    return 'above'
  }

  return hasContentBelow ? 'below' : 'none'
}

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
 * Items appearing after the first render animate in one after another, so a
 * newly registered date visibly lands in the list - whether it is appended or
 * takes the place of another item, as the appeal bullet does the stance bullet.
 * Which items those are is decided by getEnteringItemStaggerIndices. An item
 * with an id that changes its text swaps it in place instead.
 */
const VerdictTimelineBody: FC<PropsWithChildren<Props>> = (props) => {
  const { eyebrow, items, children } = props

  // The items shown by the previous render, or null before the first one.
  const previousKeysRef = useRef<ReadonlySet<string> | null>(null)

  useEffect(() => {
    previousKeysRef.current = new Set(items.map(getVerdictTimelineItemKey))
  })

  const staggerIndices = getEnteringItemStaggerIndices(
    previousKeysRef.current,
    items,
  )

  return (
    <Box
      display="flex"
      flexDirection="column"
      rowGap={2}
      background="blue100"
      borderRadius="large"
    >
      {eyebrow && <Text variant="eyebrow">{eyebrow}</Text>}
      <AnimatePresence initial={false}>
        {items.map((item, index) => {
          const staggerIndex = staggerIndices[index]
          const isNewItem = staggerIndex !== undefined
          const hiddenLine = getHiddenLine(
            getCancelledGap(
              Boolean(eyebrow) || index > 0,
              index < items.length - 1 || Boolean(children),
            ),
          )
          const bullet = (
            <Text color={item.tone === 'critical' ? 'red600' : undefined}>
              {`• ${item.text}`}
            </Text>
          )

          return (
            <motion.div
              key={getVerdictTimelineItemKey(item)}
              initial={isNewItem ? hiddenLine : false}
              animate={shownLine}
              exit={hiddenLine}
              transition={{
                delay: isNewItem ? staggerIndex * 0.2 : 0,
                duration: 0.3,
              }}
              // Clips the text to the line's height to reveal it in place.
              style={{ overflow: 'hidden' }}
            >
              {item.id ? (
                <FadeSwap swapKey={item.text}>{bullet}</FadeSwap>
              ) : (
                bullet
              )}
            </motion.div>
          )
        })}
      </AnimatePresence>
      {children}
    </Box>
  )
}

export default VerdictTimelineBody
