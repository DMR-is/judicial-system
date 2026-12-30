import type { PropsWithChildren, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { Transition } from 'motion/react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import type { CancelledGap } from './ExpandingList.logic'
import {
  getCancelledGap,
  getEnteringStaggerIndices,
  hasLeavingKey,
} from './ExpandingList.logic'
import {
  enterExitTransition,
  instantTransition,
  swapTransition,
} from './transitions'

interface Props<T> {
  items: T[]
  // Names an item across renders. An item whose key is new opens, and an
  // item whose key is gone closes, so the key has to stay with the item
  // while others are added or removed around it, not with its position.
  getKey: (item: T, index: number) => string
  renderItem: (item: T, index: number) => ReactNode
  // The row gap, in pixels, of the container the items sit in. An item of
  // no height still holds a row gap, so without this the container jumps by
  // one gap when an item is added and again when a removed one is gone. The
  // container has to be a flex column: a grid track does not give the
  // cancelling margin back.
  gap?: number
  // Whether the container shows something before the first item and after
  // the last one. It decides which gap the first and the last item cancel.
  hasContentBefore?: boolean
  hasContentAfter?: boolean
}

// The seconds between two entering items.
const STAGGER_DELAY = 0.2

// The seconds a leaving item's space waits, which is the whole fade of its
// content.
const SPACE_EXIT_DELAY = swapTransition.duration ?? 0

// The space closes in less time than it opens in for an item that enters on
// its own, so an item leaves faster than it arrives.
const spaceExitTransition: Transition = {
  ...swapTransition,
  delay: SPACE_EXIT_DELAY,
}

const exitTransition: Transition = {
  opacity: swapTransition,
  height: spaceExitTransition,
  marginTop: spaceExitTransition,
  marginBottom: spaceExitTransition,
}

// When another item leaves in the same render, the space opens on the same
// tween and delay as the leaving item's space closes. The two cancel, so the
// container keeps its height while one item takes the place of another. The
// content waits until the space is fully open, and then takes the time of
// something appearing on a page: faded in any faster, it seems to pop in.
const getEnterTransition = (
  staggerDelay: number,
  isReplacing: boolean,
): Transition => {
  const spaceTransition = isReplacing ? swapTransition : enterExitTransition
  const spaceDelay = staggerDelay + (isReplacing ? SPACE_EXIT_DELAY : 0)
  const space = { ...spaceTransition, delay: spaceDelay }

  return {
    height: space,
    marginTop: space,
    marginBottom: space,
    opacity: {
      ...enterExitTransition,
      delay: spaceDelay + (spaceTransition.duration ?? 0),
    },
  }
}

const shownItem = { opacity: 1, height: 'auto', marginTop: 0, marginBottom: 0 }

// A negative margin cancels the row gap an item of no height still holds.
const getHiddenItem = (cancelledGap: CancelledGap, gap: number) => ({
  opacity: 0,
  height: 0,
  marginTop: cancelledGap === 'above' ? -gap : 0,
  marginBottom: cancelledGap === 'below' ? -gap : 0,
})

/**
 * A list whose items open when added and close when removed.
 *
 * An item opens and closes in two steps, so that its content is never seen
 * while its box changes size, where the box would cut it off. An entering
 * item opens its space first and then fades its content in. A leaving item
 * fades its content out first and then closes its space, in less time than
 * the entrance takes. Several items entering together follow one another.
 * When one item leaves as another enters, the one space closes while the
 * other opens, so the container keeps its height.
 *
 * The items are rendered straight into the container the list sits in, with
 * no wrapper of its own. Given that container's row gap, an item cancels the
 * gap it holds while it has no height, so the container's height changes
 * smoothly and does not jump.
 *
 * The items share one AnimatePresence, which is what lets a removed item
 * play out: an item that wraps its own would be unmounted along with it.
 *
 * Items present on the first render are shown as they are. For users who ask
 * for reduced motion the list changes at once. Motion's own reduced-motion
 * setting leaves a height tween running, so the choice is made here.
 */
const ExpandingList = <T,>({
  items,
  getKey,
  renderItem,
  gap = 0,
  hasContentBefore = false,
  hasContentAfter = false,
}: Props<T>) => {
  // The keys shown by the previous render, or null before the first one.
  const previousKeysRef = useRef<ReadonlySet<string> | null>(null)
  const keys = items.map(getKey)

  useEffect(() => {
    previousKeysRef.current = new Set(keys)
  })

  const staggerIndices = getEnteringStaggerIndices(
    previousKeysRef.current,
    keys,
  )
  const isReplacing = hasLeavingKey(previousKeysRef.current, keys)

  return (
    <AnimatePresence initial={false}>
      {items.map((item, index) => (
        <ExpandingListItem
          key={keys[index]}
          staggerIndex={staggerIndices[index]}
          isReplacing={isReplacing}
          cancelledGap={getCancelledGap(
            hasContentBefore || index > 0,
            hasContentAfter || index < items.length - 1,
          )}
          gap={gap}
        >
          {renderItem(item, index)}
        </ExpandingListItem>
      ))}
    </AnimatePresence>
  )
}

interface ItemProps {
  // The item's place among the items entering with it, or undefined for an
  // item that is not entering.
  staggerIndex?: number
  // Whether another item leaves in the render this one enters in.
  isReplacing: boolean
  cancelledGap: CancelledGap
  gap: number
}

// Its own component so each opening starts clipped: the state has to belong
// to the mounted item, not to the list.
const ExpandingListItem = ({
  staggerIndex,
  isReplacing,
  cancelledGap,
  gap,
  children,
}: PropsWithChildren<ItemProps>) => {
  const isEntering = staggerIndex !== undefined
  const [isAnimating, setIsAnimating] = useState(isEntering)
  const reduceMotion = useReducedMotion()
  const hiddenItem = getHiddenItem(cancelledGap, gap)

  return (
    <motion.div
      // Only an item turned around halfway shows content while its box is
      // moving, and the clip keeps that content from painting over what is
      // next to it. Once open the item must not clip: a select menu inside
      // it renders inline.
      style={{ overflow: isAnimating ? 'hidden' : 'visible' }}
      initial={isEntering ? hiddenItem : false}
      animate={shownItem}
      exit={{
        ...hiddenItem,
        transition: reduceMotion ? instantTransition : exitTransition,
      }}
      transition={
        reduceMotion
          ? instantTransition
          : getEnterTransition(
              isEntering ? staggerIndex * STAGGER_DELAY : 0,
              isReplacing,
            )
      }
      onAnimationStart={() => setIsAnimating(true)}
      onAnimationComplete={() => setIsAnimating(false)}
    >
      {children}
    </motion.div>
  )
}

export default ExpandingList
