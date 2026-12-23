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
  // They take the booking's id and, where it names one, its room, and
  // follow the agenda from then on. The parties were told when the session
  // was entered, and the room as the agenda words it is no news to them.
  toAdopt: { session: AgendaSession; booked: BookedSession }[]
  toUpdate: {
    session: AgendaSession
    booked: BookedSession
    notify: boolean
    markScheduled: boolean
  }[]
  toDelete: { session: AgendaSession; notify: boolean }[]
  skipped: { bookingId?: string; caseNumber: string; reason: string }[]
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
    isAhead(sessionDate) &&
    (appeal.verdictAppealStatus === null ||
      appeal.verdictAppealStatus === undefined ||
      appeal.verdictAppealStatus === VerdictAppealStatus.POSTPONED ||
      appeal.verdictAppealStatus ===
        VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED)

  const sessionsByBookingId = new Map<string, AgendaSession>()
  for (const session of sessions) {
    if (session.bookingId) {
      sessionsByBookingId.set(session.bookingId, session)
    }
  }

  const unadopted = [...sessionsEnteredByHand]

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
    const sessionType = sessionTypesByBookingType[bookingType.toLowerCase()]

    if (!sessionType) {
      skip(`Booking type ${bookingType} is not a session of a verdict appeal`)
      continue
    }

    const [appeal] = matches
    const booked: BookedSession = {
      bookingId,
      caseId: appeal.caseId,
      appealCaseId: appeal.id,
      sessionType,
      sessionDate: startsAt,
      courtRoom: parsed.data.courtRoom || null,
    }

    if (session && session.appealCaseId !== appeal.id) {
      // Two appeals have carried the number, and the session is on the one
      // that is over
      plan.toDelete.push({ session, notify: false })
      session = undefined
    }

    if (session) {
      if (
        session.sessionType !== sessionType ||
        session.sessionDate.getTime() !== startsAt.getTime() ||
        // A booking without a room says nothing about the room: the court
        // may not have given it one yet, and the one stored stands
        (booked.courtRoom !== null &&
          (session.courtRoom ?? null) !== booked.courtRoom)
      ) {
        plan.toUpdate.push({
          session,
          booked,
          notify: isAhead(startsAt),
          // Only a new date brings the appeal back onto the calendar
          markScheduled:
            session.sessionDate.getTime() !== startsAt.getTime() &&
            shouldMarkScheduled(appeal, startsAt),
        })
      }

      continue
    }

    // The court's users may have booked the same session by hand already
    const enteredByHand = unadopted.findIndex(
      (candidate) =>
        candidate.appealCaseId === appeal.id &&
        candidate.sessionType === sessionType &&
        candidate.sessionDate.getTime() === startsAt.getTime(),
    )

    if (enteredByHand >= 0) {
      const [adopted] = unadopted.splice(enteredByHand, 1)
      plan.toAdopt.push({ session: adopted, booked })
      continue
    }

    plan.toCreate.push({
      booked,
      notify: isAhead(startsAt),
      markScheduled: shouldMarkScheduled(appeal, startsAt),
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
