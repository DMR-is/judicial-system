import type { VerdictTimelineItem } from './VerdictTimelineBody'

/**
 * What names an item across renders: its id when it has one, its text
 * otherwise. An item with an id keeps its place while its text changes.
 */
export const getVerdictTimelineItemKey = (item: VerdictTimelineItem): string =>
  item.id ?? item.text
