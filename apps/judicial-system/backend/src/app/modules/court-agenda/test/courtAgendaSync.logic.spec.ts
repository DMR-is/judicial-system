import addDays from 'date-fns/addDays'
import addHours from 'date-fns/addHours'
import addMinutes from 'date-fns/addMinutes'
import startOfDay from 'date-fns/startOfDay'
import subDays from 'date-fns/subDays'

import type { CourtAgendaBooking } from '@judicial/judicial-system/court-publications-client'
import {
  AppealCaseState,
  AppealCourtSessionType,
  VerdictAppealStatus,
} from '@judicial/judicial-system/types'

import {
  type AgendaAppeal,
  type AgendaSession,
  type CourtAgendaSyncInput,
  planCourtAgendaSync,
  type SessionAppeal,
  shouldHoldCancellations,
} from '../courtAgendaSync.logic'

describe('planCourtAgendaSync', () => {
  const from = new Date()
  const tomorrow = addDays(from, 1)
  const nextWeek = addDays(from, 7)
  const yesterday = subDays(from, 1)
  const nothing = {
    toCreate: [],
    toAdopt: [],
    toUpdate: [],
    toDelete: [],
    skipped: [],
    warnings: [],
  }

  const appeal: AgendaAppeal = {
    id: 'appeal-1',
    caseId: 'case-1',
    appealCaseNumber: '12/2026',
  }

  const sessionAppeal: SessionAppeal = {
    id: 'appeal-1',
    appealCaseNumber: '12/2026',
    appealState: AppealCaseState.RECEIVED,
  }

  const plan = (input: Partial<CourtAgendaSyncInput>) =>
    planCourtAgendaSync({
      bookings: [],
      appeals: [appeal],
      sessions: [],
      sessionAppeals: [sessionAppeal],
      sessionsEnteredByHand: [],
      from,
      now: from,
      ...input,
    })

  const booking = (
    overrides: Partial<CourtAgendaBooking> = {},
  ): CourtAgendaBooking => ({
    bookingId: 'booking-1',
    caseNumber: '12/2026',
    bookingType: 'Aðalmeðferð',
    startsAt: tomorrow,
    courtRoom: 'Salur 1',
    judges: [],
    lawyers: [],
    ...overrides,
  })

  const session = (overrides: Partial<AgendaSession> = {}): AgendaSession => ({
    id: 'session-1',
    caseId: 'case-1',
    appealCaseId: 'appeal-1',
    bookingId: 'booking-1',
    sessionType: AppealCourtSessionType.MAIN_HEARING,
    sessionDate: tomorrow,
    courtRoom: 'Salur 1',
    ...overrides,
  })

  it('creates a session for a booking that is not stored', () => {
    const result = plan({
      bookings: [
        booking(),
        booking({
          bookingId: 'booking-2',
          bookingType: 'Undirbúningsþinghald',
          startsAt: nextWeek,
        }),
      ],
    })

    expect(result).toEqual({
      ...nothing,
      toCreate: [
        {
          booked: {
            bookingId: 'booking-1',
            caseId: 'case-1',
            appealCaseId: 'appeal-1',
            sessionType: AppealCourtSessionType.MAIN_HEARING,
            sessionDate: tomorrow,
            courtRoom: 'Salur 1',
          },
          notify: true,
          markScheduled: true,
        },
        {
          booked: {
            bookingId: 'booking-2',
            caseId: 'case-1',
            appealCaseId: 'appeal-1',
            sessionType: AppealCourtSessionType.PREPARATORY_HEARING,
            sessionDate: nextWeek,
            courtRoom: 'Salur 1',
          },
          notify: true,
          markScheduled: true,
        },
      ],
    })
  })

  it('books a session that has no room yet', () => {
    const result = plan({ bookings: [booking({ courtRoom: undefined })] })

    expect(result.toCreate).toEqual([
      expect.objectContaining({
        booked: expect.objectContaining({ courtRoom: null }),
      }),
    ])
    expect(result.skipped).toEqual([])
  })

  it.each([
    [VerdictAppealStatus.POSTPONED, true],
    [VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED, true],
    [VerdictAppealStatus.COURT_SESSION_SCHEDULED, false],
    [VerdictAppealStatus.UNDER_ADVISEMENT, false],
    [VerdictAppealStatus.COMPLETED, false],
  ])('books on an appeal recorded as %s', (verdictAppealStatus, expected) => {
    const result = plan({
      bookings: [booking()],
      appeals: [{ ...appeal, verdictAppealStatus }],
    })

    expect(result.toCreate[0].markScheduled).toBe(expected)
  })

  // As when the agenda is read from an earlier date to fill in history
  it('stores a session that has taken place without telling anyone', () => {
    const result = plan({
      bookings: [booking({ startsAt: yesterday })],
      from: subDays(from, 7),
    })

    expect(result.toCreate).toEqual([
      expect.objectContaining({ notify: false, markScheduled: false }),
    ])
  })

  it('ties a session entered by hand to its booking', () => {
    const enteredByHand = session({ bookingId: undefined })

    const result = plan({
      bookings: [booking()],
      sessionsEnteredByHand: [enteredByHand],
    })

    expect(result).toEqual({
      ...nothing,
      toAdopt: [
        {
          session: enteredByHand,
          update: { bookingId: 'booking-1' },
          notify: false,
        },
      ],
    })
  })

  it('tells the parties when the agenda gives it another room', () => {
    const result = plan({
      bookings: [booking({ courtRoom: 'Salur 3' })],
      sessionsEnteredByHand: [session({ bookingId: undefined })],
    })

    expect(result.toAdopt[0]).toEqual(
      expect.objectContaining({
        update: { bookingId: 'booking-1', courtRoom: 'Salur 3' },
        notify: true,
      }),
    )
  })

  // The same kind of session on the same day is taken to be the one the
  // agenda lists, and the parties hear of the time the agenda gives it
  describe('a session entered by hand for another time that day', () => {
    const nine = addHours(startOfDay(tomorrow), 9)
    const quarterPast = addMinutes(nine, 15)
    const enteredByHand = session({
      bookingId: undefined,
      sessionDate: quarterPast,
    })

    it('is tied to the booking and takes its time', () => {
      const result = plan({
        bookings: [booking({ startsAt: nine })],
        sessionsEnteredByHand: [enteredByHand],
      })

      expect(result).toEqual({
        ...nothing,
        toAdopt: [
          {
            session: enteredByHand,
            update: { bookingId: 'booking-1', sessionDate: nine },
            notify: true,
          },
        ],
      })
    })

    it('is left alone when another could as well be the booking', () => {
      const result = plan({
        bookings: [booking({ startsAt: nine })],
        sessionsEnteredByHand: [
          enteredByHand,
          session({
            id: 'session-2',
            bookingId: undefined,
            sessionDate: addMinutes(nine, 30),
          }),
        ],
      })

      expect(result.toAdopt).toEqual([])
      expect(result.toCreate).toHaveLength(1)
      expect(result.warnings).toHaveLength(1)
    })

    it('is left alone when two bookings could as well be it', () => {
      const result = plan({
        bookings: [
          booking({ startsAt: nine }),
          booking({ bookingId: 'booking-2', startsAt: addHours(nine, 4) }),
        ],
        sessionsEnteredByHand: [enteredByHand],
      })

      expect(result.toAdopt).toEqual([])
      expect(result.toCreate).toHaveLength(2)
    })

    it('goes to the booking for its very time, not an earlier one', () => {
      const result = plan({
        bookings: [
          booking({ startsAt: nine }),
          booking({ bookingId: 'booking-2', startsAt: quarterPast }),
        ],
        sessionsEnteredByHand: [enteredByHand],
      })

      expect(result.toAdopt).toEqual([
        {
          session: enteredByHand,
          update: { bookingId: 'booking-2' },
          notify: false,
        },
      ])
      expect(result.toCreate).toEqual([
        expect.objectContaining({
          booked: expect.objectContaining({ bookingId: 'booking-1' }),
        }),
      ])
    })

    it('is left alone when a booking of that day is already stored', () => {
      const result = plan({
        bookings: [
          booking({ startsAt: nine }),
          booking({ bookingId: 'booking-2', startsAt: addHours(nine, 4) }),
        ],
        sessions: [session({ sessionDate: nine })],
        sessionsEnteredByHand: [enteredByHand],
      })

      expect(result.toAdopt).toEqual([])
      expect(result.toCreate).toHaveLength(1)
    })

    it('keeps its room when the booking names none', () => {
      const result = plan({
        bookings: [booking({ startsAt: nine, courtRoom: undefined })],
        sessionsEnteredByHand: [enteredByHand],
      })

      expect(result.toAdopt[0].update).toEqual({
        bookingId: 'booking-1',
        sessionDate: nine,
      })
    })
  })

  it('books beside a session entered by hand for another time', () => {
    const result = plan({
      bookings: [booking()],
      sessionsEnteredByHand: [
        session({ bookingId: undefined, sessionDate: nextWeek }),
      ],
    })

    expect(result.toAdopt).toEqual([])
    expect(result.toCreate).toHaveLength(1)
  })

  it('does nothing for a booking that is stored as it stands', () => {
    expect(plan({ bookings: [booking()], sessions: [session()] })).toEqual(
      nothing,
    )
  })

  it.each([
    ['time', { startsAt: nextWeek }],
    ['room', { courtRoom: 'Salur 2' }],
    ['type', { bookingType: 'Undirbúningsþinghald' }],
  ])('updates a session whose %s changed', (_, change) => {
    const stored = session()

    const result = plan({ bookings: [booking(change)], sessions: [stored] })

    expect(result.toCreate).toEqual([])
    expect(result.toDelete).toEqual([])
    expect(result.toUpdate).toHaveLength(1)
    expect(result.toUpdate[0].session).toBe(stored)
  })

  it('puts a postponed appeal back on the calendar when its booking moves', () => {
    const postponed = [
      { ...appeal, verdictAppealStatus: VerdictAppealStatus.POSTPONED },
    ]
    const moved = plan({
      bookings: [booking({ startsAt: nextWeek })],
      appeals: postponed,
      sessions: [session()],
    })
    const newRoom = plan({
      bookings: [booking({ courtRoom: 'Salur 2' })],
      appeals: postponed,
      sessions: [session()],
    })

    expect(moved.toUpdate[0].markScheduled).toBe(true)
    expect(newRoom.toUpdate[0].markScheduled).toBe(false)
  })

  it('clears the room of a session that moves without being given one', () => {
    const result = plan({
      bookings: [booking({ startsAt: nextWeek, courtRoom: undefined })],
      sessions: [session()],
    })

    expect(result.toUpdate[0].update).toEqual({
      sessionDate: nextWeek,
      courtRoom: null,
    })
  })

  it('moves a stored session whose booking took a type that is not known', () => {
    const result = plan({
      bookings: [booking({ startsAt: nextWeek, bookingType: 'Annað' })],
      sessions: [session()],
    })

    expect(result.toUpdate[0].update).toEqual({ sessionDate: nextWeek })
    expect(result.skipped).toEqual([])
    expect(result.warnings).toHaveLength(1)
  })

  it('updates a past session whose booking moved forward', () => {
    const stored = session({ sessionDate: yesterday })

    const result = plan({ bookings: [booking()], sessions: [stored] })

    expect(result.toCreate).toEqual([])
    expect(result.toUpdate).toHaveLength(1)
  })

  it('cancels an upcoming session whose booking left the agenda', () => {
    const stored = session()

    const result = plan({
      bookings: [booking({ bookingId: 'booking-9', caseNumber: '99/2026' })],
      sessions: [stored],
    })

    expect(result.toDelete).toEqual([{ session: stored, notify: true }])
    expect(result.toCreate).toEqual([])
  })

  it('does not tell the parties of an appeal that is over', () => {
    const stored = session()

    const result = plan({
      sessions: [stored],
      sessionAppeals: [
        { ...sessionAppeal, appealState: AppealCaseState.WITHDRAWN },
      ],
    })

    expect(result.toDelete).toEqual([{ session: stored, notify: false }])
  })

  it('keeps a past session whose booking is no longer listed', () => {
    const result = plan({ sessions: [session({ sessionDate: yesterday })] })

    expect(result).toEqual(nothing)
  })

  // The case number was mistyped on one appeal and has been corrected
  describe('a session stored on an appeal that lost the case number', () => {
    const stored = session()
    const corrected = { ...sessionAppeal, appealCaseNumber: '21/2026' }

    it('is removed when no appeal carries the number', () => {
      const result = plan({
        bookings: [booking()],
        appeals: [],
        sessions: [stored],
        sessionAppeals: [corrected],
      })

      expect(result.toDelete).toEqual([{ session: stored, notify: true }])
      expect(result.toCreate).toEqual([])
    })

    it('moves to the appeal that carries the number now', () => {
      const result = plan({
        bookings: [booking()],
        appeals: [{ ...appeal, id: 'appeal-2', caseId: 'case-2' }],
        sessions: [stored],
        sessionAppeals: [corrected],
      })

      expect(result.toDelete).toEqual([{ session: stored, notify: true }])
      expect(result.toCreate).toEqual([
        expect.objectContaining({
          booked: expect.objectContaining({
            bookingId: 'booking-1',
            appealCaseId: 'appeal-2',
          }),
        }),
      ])
    })

    it('goes quietly when it has already taken place', () => {
      const past = session({ sessionDate: yesterday })

      const result = plan({
        bookings: [booking()],
        appeals: [],
        sessions: [past],
        sessionAppeals: [corrected],
      })

      expect(result.toDelete).toEqual([{ session: past, notify: false }])
    })

    it('stays when the booking arrives without its case number', () => {
      const result = plan({
        bookings: [booking({ caseNumber: undefined })],
        appeals: [],
        sessions: [stored],
        sessionAppeals: [sessionAppeal],
      })

      expect(result).toEqual(nothing)
    })
  })

  it('keeps the session of an appeal that is over while it is listed', () => {
    const result = plan({
      bookings: [booking()],
      appeals: [],
      sessions: [session()],
      sessionAppeals: [
        { ...sessionAppeal, appealState: AppealCaseState.COMPLETED },
      ],
    })

    expect(result).toEqual(nothing)
  })

  it('ignores a booking for a case that has no open verdict appeal', () => {
    const result = plan({
      bookings: [booking({ caseNumber: '99/2026' })],
    })

    expect(result).toEqual(nothing)
  })

  it.each([
    ['has an invalid time', { startsAt: new Date('nonsense') }, 'startsAt'],
    ['has no id', { bookingId: undefined }, 'bookingId'],
    ['is of another kind', { bookingType: 'Dómsuppsaga' }, 'Dómsuppsaga'],
  ])('skips a booking that %s', (_, change, reason) => {
    const result = plan({ bookings: [booking(change)] })

    expect(result.toCreate).toEqual([])
    expect(result.skipped).toEqual([
      expect.objectContaining({
        caseNumber: '12/2026',
        reason: expect.stringContaining(reason),
      }),
    ])
  })

  it('keeps the session of a booking that can no longer be stored', () => {
    const result = plan({
      bookings: [booking({ startsAt: new Date('nonsense') })],
      sessions: [session()],
    })

    expect(result.toDelete).toEqual([])
    expect(result.toUpdate).toEqual([])
    expect(result.skipped).toHaveLength(1)
  })

  // The court may simply not have given the session a room yet
  it('keeps the stored room while the booking names none', () => {
    const result = plan({
      bookings: [booking({ courtRoom: undefined })],
      sessions: [session()],
    })

    expect(result).toEqual(nothing)
  })

  it('skips a booking whose case number two verdict appeals carry', () => {
    const result = plan({
      bookings: [booking()],
      appeals: [appeal, { ...appeal, id: 'appeal-2', caseId: 'case-2' }],
    })

    expect(result.toCreate).toEqual([])
    expect(result.skipped).toHaveLength(1)
  })
})

describe('shouldHoldCancellations', () => {
  it.each([
    // bookings, cancellations, upcoming sessions, held
    [100, 0, 10, false],
    [100, 1, 1, false],
    [100, 1, 10, false],
    [100, 2, 2, false],
    [100, 5, 10, false],
    [100, 6, 10, true],
    [100, 4, 4, true],
    [100, 3, 4, true],
    [0, 1, 1, true],
    [0, 0, 0, false],
  ])(
    'with %i bookings, %i cancellations of %i sessions: %s',
    (bookingCount, cancellationCount, upcomingSessionCount, expected) => {
      expect(
        shouldHoldCancellations({
          bookingCount,
          cancellationCount,
          upcomingSessionCount,
        }),
      ).toBe(expected)
    },
  )
})
