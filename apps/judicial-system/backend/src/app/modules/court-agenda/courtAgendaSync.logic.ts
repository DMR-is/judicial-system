import { z } from 'zod'

import type { CourtAgendaBooking } from '@judicial/judicial-system/court-publications-client'
import { AppealCourtSessionType } from '@judicial/judicial-system/types'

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
// value has to be caught here.
const sessionBookingSchema = z.object({
  bookingId: z.string().min(1),
  startsAt: z.date(),
  bookingType: z.string().trim().min(1),
  courtRoom: z.string().trim().min(1),
})

export type AgendaAppeal = Pick<
  AppealCase,
  'id' | 'caseId' | 'appealCaseNumber'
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
  courtRoom: string
}

export interface SessionToDelete {
  session: AgendaSession
  // Whether the parties are told. Not for a session that has taken place or
  // one in an appeal that is over: nobody is waiting for either.
  notify: boolean
  // The booking left the agenda, as opposed to the session having been
  // stored on an appeal the booking does not belong to
  leftAgenda: boolean
}

export interface CourtAgendaSyncPlan {
  toCreate: BookedSession[]
  toUpdate: { session: AgendaSession; booked: BookedSession }[]
  toDelete: SessionToDelete[]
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
  from: Date
}

// Works out what has to change in the stored sessions for them to say what
// the agenda says. Only sessions that came from the agenda are ever changed
// or removed.
export const planCourtAgendaSync = ({
  bookings,
  appeals,
  sessions,
  sessionAppeals,
  from,
}: CourtAgendaSyncInput): CourtAgendaSyncPlan => {
  const plan: CourtAgendaSyncPlan = {
    toCreate: [],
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
  const isUpcoming = (session: AgendaSession) =>
    session.sessionDate.getTime() >= from.getTime()
  const shouldNotify = (session: AgendaSession) => {
    const appeal = sessionAppealsById.get(session.appealCaseId)

    return (
      isUpcoming(session) &&
      appeal !== undefined &&
      !isVerdictAppealOver(appeal)
    )
  }

  const sessionsByBookingId = new Map<string, AgendaSession>()
  for (const session of sessions) {
    if (session.bookingId) {
      sessionsByBookingId.set(session.bookingId, session)
    }
  }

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
    if (
      session &&
      sessionAppealsById.get(session.appealCaseId)?.appealCaseNumber?.trim() !==
        caseNumber
    ) {
      plan.toDelete.push({
        session,
        notify: shouldNotify(session),
        leftAgenda: false,
      })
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

    const { bookingId, startsAt, bookingType, courtRoom } = parsed.data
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
      courtRoom,
    }

    if (!session) {
      plan.toCreate.push(booked)
    } else if (session.appealCaseId !== appeal.id) {
      // Two appeals have carried the number, and the session is on the one
      // that is over
      plan.toDelete.push({ session, notify: false, leftAgenda: false })
      plan.toCreate.push(booked)
    } else if (
      session.sessionType !== sessionType ||
      session.sessionDate.getTime() !== startsAt.getTime() ||
      session.courtRoom !== courtRoom
    ) {
      plan.toUpdate.push({ session, booked })
    }
  }

  for (const session of sessions) {
    if (
      session.bookingId &&
      !bookingIdsOnAgenda.has(session.bookingId) &&
      isUpcoming(session)
    ) {
      plan.toDelete.push({
        session,
        notify: shouldNotify(session),
        leftAgenda: true,
      })
    }
  }

  return plan
}
