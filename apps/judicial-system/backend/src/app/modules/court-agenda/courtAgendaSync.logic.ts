import isSameDay from 'date-fns/isSameDay'
import { z } from 'zod'

import type { CourtAgendaBooking } from '@judicial/judicial-system/court-publications-client'
import {
  AppealCourtSessionType,
  VerdictAppealStatus,
} from '@judicial/judicial-system/types'

import { isVerdictAppealOver } from '../appeal-case/appealCase.helpers'
import type { AppealCase, AppealCourtSession } from '../repository'

// The kinds of booking on the Court of Appeals' agenda that are sessions in
// a verdict appeal, by the name the agenda gives them. The court does not
// publish the pronouncement of a verdict, so that kind never comes from here.
const sessionTypesByBookingType: Record<string, AppealCourtSessionType> = {
  aðalmeðferð: AppealCourtSessionType.MAIN_HEARING,
  undirbúningsþinghald: AppealCourtSessionType.PREPARATORY_HEARING,
}

// What a booking must carry before it can be stored as a session. The
// court's service is not held to its schema, so a missing or malformed
// value has to be caught here. The room is the one thing a session can do
// without: the court may publish a session before it has given it one.
const sessionBookingSchema = z.object({
  bookingId: z.string().min(1),
  startsAt: z.date(),
  bookingType: z.string().trim().min(1),
  courtRoom: z.string().trim().optional(),
})

export type AgendaAppeal = Pick<
  AppealCase,
  'id' | 'caseId' | 'appealCaseNumber' | 'verdictAppealStatus'
>

// The appeal a stored session hangs on, as it stands now
export type SessionAppeal = Pick<
  AppealCase,
  'id' | 'appealCaseNumber' | 'appealState'
>

export type AgendaSession = Pick<
  AppealCourtSession,
  | 'id'
  | 'caseId'
  | 'appealCaseId'
  | 'bookingId'
  | 'sessionType'
  | 'sessionDate'
  | 'courtRoom'
>

export interface BookedSession {
  bookingId: string
  caseId: string
  appealCaseId: string
  sessionType: AppealCourtSessionType
  sessionDate: Date
  courtRoom: string | null
}

// What is written to a stored session. A field that is left out stays as it
// is; a room of null clears it.
export interface SessionUpdate {
  sessionType?: AppealCourtSessionType
  sessionDate?: Date
  courtRoom?: string | null
}

// For each change, `notify` says whether the parties are told. They are not
// told of a session that has already taken place, nor of one in an appeal
// that is over: nobody is waiting for either.
export interface CourtAgendaSyncPlan {
  toCreate: {
    booked: BookedSession
    notify: boolean
    // Whether the appeal is put on the calendar, as it is when the court's
    // users book a session by hand
    markScheduled: boolean
  }[]
  // Sessions the court's users entered by hand that the agenda now lists.
  // They take the booking's id and follow the agenda from then on. The
  // parties were told when the session was entered, so they are only told
  // again when the agenda gives it another time or room.
  toAdopt: {
    session: AgendaSession
    update: SessionUpdate & { bookingId: string }
    notify: boolean
  }[]
  toUpdate: {
    session: AgendaSession
    update: SessionUpdate
    notify: boolean
    markScheduled: boolean
  }[]
  toDelete: { session: AgendaSession; notify: boolean }[]
  skipped: { bookingId?: string; caseNumber: string; reason: string }[]
  // Things a person may want to look at, though the sync carried on
  warnings: string[]
}

export interface CourtAgendaSyncInput {
  // The whole agenda from `from` on
  bookings: CourtAgendaBooking[]
  // The open verdict appeals whose case number is on the agenda
  appeals: AgendaAppeal[]
  // The stored sessions that came from the agenda and either take place
  // from `from` on or carry the id of a booking on the agenda
  sessions: AgendaSession[]
  // The appeals those sessions hang on, open or not
  sessionAppeals: SessionAppeal[]
  // The sessions of `appeals` that were entered by hand
  sessionsEnteredByHand: AgendaSession[]
  from: Date
  now: Date
}

// Whether a session ahead puts the appeal on the calendar. It does not once
// the court has moved the appeal past its sessions.
export const canBePutOnCalendar = (
  appeal: Pick<AppealCase, 'verdictAppealStatus'>,
): boolean =>
  appeal.verdictAppealStatus === null ||
  appeal.verdictAppealStatus === undefined ||
  appeal.verdictAppealStatus === VerdictAppealStatus.POSTPONED ||
  appeal.verdictAppealStatus === VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED

// What a booking changes in a session that is already stored. A booking
// without a room says nothing about the room while the time stands: the
// court may not have given it one yet. When a session that follows the
// agenda moves, the room that was stored can no longer be relied on and is
// cleared. A session entered by hand keeps the room the court typed, as its
// time only differs from the agenda's by how it was typed.
const changesTo = (
  stored: AgendaSession,
  booked: BookedSession,
  isEnteredByHand: boolean,
): SessionUpdate => {
  const isMoved = stored.sessionDate.getTime() !== booked.sessionDate.getTime()
  const storedRoom = stored.courtRoom ?? null
  const courtRoom =
    booked.courtRoom ?? (isMoved && !isEnteredByHand ? null : storedRoom)

  return {
    ...(stored.sessionType !== booked.sessionType && {
      sessionType: booked.sessionType,
    }),
    ...(isMoved && { sessionDate: booked.sessionDate }),
    ...(courtRoom !== storedRoom && { courtRoom }),
  }
}

// Works out what has to change in the stored sessions for them to say what
// the agenda says. A session entered by hand is only ever touched to tie it
// to the booking it describes.
export const planCourtAgendaSync = ({
  bookings,
  appeals,
  sessions,
  sessionAppeals,
  sessionsEnteredByHand,
  from,
  now,
}: CourtAgendaSyncInput): CourtAgendaSyncPlan => {
  const plan: CourtAgendaSyncPlan = {
    toCreate: [],
    toAdopt: [],
    toUpdate: [],
    toDelete: [],
    skipped: [],
    warnings: [],
  }

  const appealsByCaseNumber = new Map<string, AgendaAppeal[]>()
  for (const appeal of appeals) {
    if (appeal.appealCaseNumber) {
      const caseNumber = appeal.appealCaseNumber.trim()
      appealsByCaseNumber.set(caseNumber, [
        ...(appealsByCaseNumber.get(caseNumber) ?? []),
        appeal,
      ])
    }
  }

  const sessionAppealsById = new Map(
    sessionAppeals.map((appeal) => [appeal.id, appeal]),
  )
  const isAhead = (date: Date) => date.getTime() >= now.getTime()
  const toDelete = (session: AgendaSession) => {
    const appeal = sessionAppealsById.get(session.appealCaseId)

    plan.toDelete.push({
      session,
      notify:
        isAhead(session.sessionDate) &&
        appeal !== undefined &&
        !isVerdictAppealOver(appeal),
    })
  }

  // A session ahead puts the appeal on the calendar, as booking one by hand
  // does, unless the court has moved the appeal past its sessions.
  const shouldMarkScheduled = (appeal: AgendaAppeal, sessionDate: Date) =>
    isAhead(sessionDate) && canBePutOnCalendar(appeal)

  const sessionsByBookingId = new Map<string, AgendaSession>()
  for (const session of sessions) {
    if (session.bookingId) {
      sessionsByBookingId.set(session.bookingId, session)
    }
  }

  const unadopted = [...sessionsEnteredByHand]

  // The bookings that are not stored yet, each to be tied to a session
  // entered by hand or stored as a new one once all of them are known
  // Every booking that is a session of one of the appeals
  const allBooked: BookedSession[] = []
  const unstored: {
    booked: BookedSession
    appeal: AgendaAppeal
    caseNumber: string
  }[] = []

  // Every booking the agenda still lists, including those that cannot be
  // stored: a session is only cancelled when its booking is gone.
  const bookingIdsOnAgenda = new Set<string>()

  for (const booking of bookings) {
    const caseNumber = booking.caseNumber?.trim() ?? ''
    let session: AgendaSession | undefined

    if (booking.bookingId) {
      bookingIdsOnAgenda.add(booking.bookingId)
      session = sessionsByBookingId.get(booking.bookingId)
    }

    // A session whose appeal no longer carries the booking's case number was
    // stored on the wrong appeal: the number was mistyped and has since been
    // corrected. It goes, whether or not the booking finds another appeal.
    // A booking that arrives without its case number says nothing either
    // way, and its session stays.
    if (
      session &&
      caseNumber !== '' &&
      sessionAppealsById.get(session.appealCaseId)?.appealCaseNumber?.trim() !==
        caseNumber
    ) {
      toDelete(session)
      session = undefined
    }

    // Most of the agenda is cases that are not in this system at all. The
    // session of an appeal that is over finds no match either, and stays.
    const matches = appealsByCaseNumber.get(caseNumber)

    if (!matches) {
      continue
    }

    const skip = (reason: string) =>
      plan.skipped.push({ bookingId: booking.bookingId, caseNumber, reason })

    if (matches.length > 1) {
      skip(`${matches.length} verdict appeals carry the case number`)
      continue
    }

    const parsed = sessionBookingSchema.safeParse(booking)

    if (!parsed.success) {
      skip(
        `Missing or invalid ${parsed.error.issues
          .map((issue) => issue.path.join('.'))
          .join(', ')}`,
      )
      continue
    }

    const { bookingId, startsAt, bookingType } = parsed.data
    const [appeal] = matches

    if (session && session.appealCaseId !== appeal.id) {
      // Two appeals have carried the number, and the session is on the one
      // that is over
      plan.toDelete.push({ session, notify: false })
      session = undefined
    }

    let sessionType = sessionTypesByBookingType[bookingType.toLowerCase()]

    if (!sessionType) {
      if (!session) {
        skip(`Booking type ${bookingType} is not a session of a verdict appeal`)
        continue
      }

      // A session already stored still follows its booking's time and room,
      // or it would go on showing a date the court has left
      sessionType = session.sessionType
      plan.warnings.push(
        `Booking ${bookingId} of appeal case ${caseNumber} now has type ${bookingType}, which is not a session of a verdict appeal; keeping it as ${sessionType}`,
      )
    }

    const booked: BookedSession = {
      bookingId,
      caseId: appeal.caseId,
      appealCaseId: appeal.id,
      sessionType,
      sessionDate: startsAt,
      courtRoom: parsed.data.courtRoom || null,
    }

    allBooked.push(booked)

    if (session) {
      const update = changesTo(session, booked, false)

      if (Object.keys(update).length > 0) {
        plan.toUpdate.push({
          session,
          update,
          notify: isAhead(startsAt),
          // Only a new date brings the appeal back onto the calendar
          markScheduled:
            update.sessionDate !== undefined &&
            shouldMarkScheduled(appeal, startsAt),
        })
      }

      continue
    }

    unstored.push({ booked, appeal, caseNumber })
  }

  // The court's users may have booked a session by hand before the agenda
  // listed it. One entered for the very time of a booking is that booking's,
  // and those are settled first so that no other booking takes it.
  const adopt = (enteredByHand: AgendaSession, booked: BookedSession) => {
    const update = changesTo(enteredByHand, booked, true)

    unadopted.splice(unadopted.indexOf(enteredByHand), 1)
    plan.toAdopt.push({
      session: enteredByHand,
      update: { ...update, bookingId: booked.bookingId },
      // The parties hold a mail with what the court typed
      notify:
        (update.sessionDate !== undefined || update.courtRoom !== undefined) &&
        isAhead(booked.sessionDate),
    })
  }
  const isSameSession = (
    booked: BookedSession,
    other: Pick<BookedSession, 'appealCaseId' | 'sessionType' | 'sessionDate'>,
  ) =>
    other.appealCaseId === booked.appealCaseId &&
    other.sessionType === booked.sessionType &&
    isSameDay(other.sessionDate, booked.sessionDate)

  const unmatched: typeof unstored = []
  for (const entry of unstored) {
    const { booked } = entry
    const atSameTime = unadopted.find(
      (candidate) =>
        isSameSession(booked, candidate) &&
        candidate.sessionDate.getTime() === booked.sessionDate.getTime(),
    )

    if (atSameTime) {
      adopt(atSameTime, booked)
    } else {
      unmatched.push(entry)
    }
  }

  for (const { booked, appeal, caseNumber } of unmatched) {
    // Failing that, a session of the same kind on the same day is taken to
    // be the booking's even where the time typed is not quite the agenda's,
    // but only when the day leaves no doubt: one such session, and no other
    // booking of that kind, stored or not.
    const sameDay = unadopted.filter((candidate) =>
      isSameSession(booked, candidate),
    )
    const bookingsThatDay = allBooked.filter((other) =>
      isSameSession(booked, other),
    )

    if (sameDay.length === 1 && bookingsThatDay.length === 1) {
      adopt(sameDay[0], booked)
      continue
    }

    if (sameDay.length > 0) {
      plan.warnings.push(
        `Booking ${booked.bookingId} of appeal case ${caseNumber} could not be tied with certainty to a session entered by hand that day; storing it as a new session`,
      )
    }

    plan.toCreate.push({
      booked,
      notify: isAhead(booked.sessionDate),
      markScheduled: shouldMarkScheduled(appeal, booked.sessionDate),
    })
  }

  for (const session of sessions) {
    if (
      session.bookingId &&
      !bookingIdsOnAgenda.has(session.bookingId) &&
      session.sessionDate.getTime() >= from.getTime()
    ) {
      toDelete(session)
    }
  }

  return plan
}

// Whether the sessions whose bookings have left the agenda wait for a person
// to confirm that they are cancelled. An agenda that lists nothing, or that
// has lost more than half of what was booked, is far more likely a fault in
// the court's service than that many sessions being cancelled at once, and
// cancelling mails every party. One or two are always let through: a hearing
// that is called off, even one set for two days, is the ordinary case.
export const shouldHoldCancellations = ({
  bookingCount,
  cancellationCount,
  upcomingSessionCount,
}: {
  bookingCount: number
  cancellationCount: number
  upcomingSessionCount: number
}): boolean =>
  cancellationCount > 0 &&
  (bookingCount === 0 ||
    (cancellationCount > 2 && cancellationCount * 2 > upcomingSessionCount))
