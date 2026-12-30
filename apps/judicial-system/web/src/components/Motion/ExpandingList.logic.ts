// Which of its container's row gaps an item closes while it has no height.
export type CancelledGap = 'above' | 'below' | 'none'

/**
 * Decides which items of a list should animate in, and in what order, given
 * the keys the previous render showed.
 *
 * An item is entering when the previous render did not show its key, whether
 * it was appended or took the place of another item. Entering items are
 * staggered in the order they appear in the list.
 *
 * Returns one entry per key: its stagger index if it is entering, `undefined`
 * otherwise. Nothing enters before the first render has happened, which is
 * signalled by `previousKeys` being `null`.
 */
export const getEnteringStaggerIndices = (
  previousKeys: ReadonlySet<string> | null,
  keys: string[],
): (number | undefined)[] => {
  if (previousKeys === null) {
    return keys.map(() => undefined)
  }

  let enteringCount = 0

  return keys.map((key) =>
    previousKeys.has(key) ? undefined : enteringCount++,
  )
}

/**
 * Whether a key the previous render showed is gone from the given keys, its
 * item either removed or replaced by another. Nothing leaves before the first
 * render has happened, which is signalled by `previousKeys` being `null`.
 */
export const hasLeavingKey = (
  previousKeys: ReadonlySet<string> | null,
  keys: string[],
): boolean => {
  if (previousKeys === null) {
    return false
  }

  const currentKeys = new Set(keys)

  return [...previousKeys].some((key) => !currentKeys.has(key))
}

/**
 * Which row gap an item of no height has to close, from what it sits next
 * to in its container:
 * - above: something is above the item, so it closes up towards that.
 * - below: the item is first in the container, where a negative top margin
 *   would pull it out over the top edge, so what is below closes up towards
 *   it.
 * - none: the item is alone in the container and there is no gap.
 */
export const getCancelledGap = (
  hasContentAbove: boolean,
  hasContentBelow: boolean,
): CancelledGap => {
  if (hasContentAbove) {
    return 'above'
  }

  return hasContentBelow ? 'below' : 'none'
}
