import { getIndictmentAppealDeadline } from '@judicial/judicial-system/types'

export interface ProsecutionSupremeCourtAppealDeadline {
  deadlineDate: Date
  isDeadlineExpired: boolean
}

/**
 * The prosecution's time to take the Court of Appeals' verdict to the Supreme
 * Court: 28 days from the verdict date the Court of Appeals enters itself
 * (the verdict appeal's appealRulingDate), to the end of the last day.
 *
 * The one place the rule lives. The public prosecution office's overview and
 * the page where the appeal prosecutor decides on the verdict both read it
 * from here.
 */
export const getProsecutionSupremeCourtAppealDeadline = (
  appealRulingDate: string | null | undefined,
): ProsecutionSupremeCourtAppealDeadline | undefined =>
  appealRulingDate
    ? getIndictmentAppealDeadline({ baseDate: new Date(appealRulingDate) })
    : undefined
