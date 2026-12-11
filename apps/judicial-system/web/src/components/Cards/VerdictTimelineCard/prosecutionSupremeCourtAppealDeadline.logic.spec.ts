import addDays from 'date-fns/addDays'

import { formatDate } from '@judicial/judicial-system/formatters'

import { getProsecutionSupremeCourtAppealDeadline } from './prosecutionSupremeCourtAppealDeadline.logic'

describe('getProsecutionSupremeCourtAppealDeadline', () => {
  it('runs 28 days from the ruling date, to the end of the day', () => {
    const deadline = getProsecutionSupremeCourtAppealDeadline(
      new Date(2026, 4, 16, 14, 0).toISOString(),
    )

    expect(formatDate(deadline?.deadlineDate)).toBe('13.06.2026')
    expect(deadline?.deadlineDate.getHours()).toBe(23)
    expect(deadline?.deadlineDate.getMinutes()).toBe(59)
  })

  // Built from the clock: a fixed date passes until the window closes.
  it('follows the ruling date and is open while the window is', () => {
    const rulingDate = new Date()
    const deadline = getProsecutionSupremeCourtAppealDeadline(
      rulingDate.toISOString(),
    )

    expect(formatDate(deadline?.deadlineDate)).toBe(
      formatDate(addDays(rulingDate, 28)),
    )
    expect(deadline?.isDeadlineExpired).toBe(false)
  })

  it('is open through the last day and expired the day after', () => {
    expect(
      getProsecutionSupremeCourtAppealDeadline(
        addDays(new Date(), -28).toISOString(),
      )?.isDeadlineExpired,
    ).toBe(false)
    expect(
      getProsecutionSupremeCourtAppealDeadline(
        addDays(new Date(), -29).toISOString(),
      )?.isDeadlineExpired,
    ).toBe(true)
  })

  it.each([undefined, null, ''])(
    'is undefined without a ruling date (%p)',
    (appealRulingDate) => {
      expect(
        getProsecutionSupremeCourtAppealDeadline(appealRulingDate),
      ).toBeUndefined()
    },
  )
})
