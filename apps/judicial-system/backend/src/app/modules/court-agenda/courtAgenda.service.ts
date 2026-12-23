import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { Inject, Injectable } from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import {
  COURT_OF_APPEALS_PUBLICATIONS_ID,
  CourtAgendaBooking,
  CourtPublicationsClientService,
} from '@judicial/judicial-system/court-publications-client'
import { type Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  VerdictAppealStatus,
} from '@judicial/judicial-system/types'

import { getOrCreateTransaction } from '../../middleware'
import { queueMessagesAfterCommit } from '../../middleware/queueMessagesAfterCommit'
import {
  AppealCaseRepositoryService,
  AppealCourtSessionRepositoryService,
} from '../repository'
import { planCourtAgendaSync } from './courtAgendaSync.logic'

// One run cancels at most this many sessions without question. Beyond it, a
// run that would cancel most of what is booked is held back.
const UNQUESTIONED_CANCELLATIONS = 5

export interface CourtAgendaSyncResult {
  created: number
  // Sessions entered by hand that were tied to their booking on the agenda
  adopted: number
  updated: number
  deleted: number
  skipped: number
  failed: number
}

@Injectable()
export class CourtAgendaService {
  constructor(
    private readonly courtPublicationsClientService: CourtPublicationsClientService,
    private readonly appealCaseRepositoryService: AppealCaseRepositoryService,
    private readonly appealCourtSessionRepositoryService: AppealCourtSessionRepositoryService,
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  getCourtOfAppealsAgenda(
    dateFrom: Date,
    dateTo?: Date,
  ): Promise<CourtAgendaBooking[]> {
    return this.courtPublicationsClientService.getPublishedBookings({
      courts: [COURT_OF_APPEALS_PUBLICATIONS_ID],
      dateFrom,
      dateTo,
    })
  }

  // Stores one session's change apart from the others, so that one that
  // cannot be stored is undone and reported while the rest of the run
  // stands. The parties are only told of a change that was stored.
  private async applyChange(
    description: string,
    transaction: Transaction,
    change: (transaction: Transaction) => Promise<Message | undefined>,
  ): Promise<boolean> {
    try {
      const message = await this.sequelize.transaction({ transaction }, change)

      if (message) {
        queueMessagesAfterCommit(message)
      }

      return true
    } catch (error) {
      this.logger.error(
        `Failed to ${description} while syncing the Court of Appeals' agenda`,
        { error },
      )

      return false
    }
  }

  private async markScheduled(appealCaseId: string, transaction: Transaction) {
    await this.appealCaseRepositoryService.update(
      appealCaseId,
      { verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED },
      { transaction },
    )
  }

  // Makes the sessions of the verdict appeals say what the Court of Appeals'
  // published agenda says from the given time on, and tells the parties of
  // each session that was booked, changed or cancelled once the changes have
  // committed. An agenda that cannot be read in full changes nothing.
  //
  // A run that would cancel most of what is booked holds the cancellations
  // back, unless the caller confirms them.
  async syncCourtOfAppealsAgenda(
    dateFrom: Date,
    confirmCancellations = false,
  ): Promise<CourtAgendaSyncResult> {
    // Read before the transaction opens: the court's service can take
    // minutes to answer, and a database connection should not wait on it
    const bookings = await this.getCourtOfAppealsAgenda(dateFrom)

    const transaction = await getOrCreateTransaction(this.sequelize)

    const caseNumbers = [
      ...new Set(
        bookings
          .map((booking) => booking.caseNumber?.trim())
          .filter((caseNumber): caseNumber is string => Boolean(caseNumber)),
      ),
    ]
    const bookingIds = bookings
      .map((booking) => booking.bookingId)
      .filter((bookingId): bookingId is string => Boolean(bookingId))

    const appeals =
      await this.appealCaseRepositoryService.findOpenVerdictAppealsByAppealCaseNumbers(
        caseNumbers,
        { transaction },
      )
    const sessions =
      await this.appealCourtSessionRepositoryService.findBookedOnAgenda(
        dateFrom,
        bookingIds,
        { transaction },
      )
    const sessionAppeals = await this.appealCaseRepositoryService.findByIds(
      [...new Set(sessions.map((session) => session.appealCaseId))],
      { transaction },
    )
    const sessionsEnteredByHand =
      await this.appealCourtSessionRepositoryService.findEnteredByHand(
        appeals.map((appeal) => appeal.id),
        { transaction },
      )

    const plan = planCourtAgendaSync({
      bookings,
      appeals,
      sessions,
      sessionAppeals,
      sessionsEnteredByHand,
      from: dateFrom,
      now: new Date(),
    })

    for (const { bookingId, caseNumber, reason } of plan.skipped) {
      this.logger.warn(
        `Skipping booking ${bookingId} of appeal case ${caseNumber} on the Court of Appeals' agenda: ${reason}`,
      )
    }

    // An agenda that lists nothing, or that would cost most of what is
    // booked, is far more likely a fault in the court's service than that
    // many sessions being cancelled at once. Cancelling mails every party,
    // so those cancellations wait for a person to confirm them.
    const upcoming = sessions.filter(
      (session) => session.sessionDate.getTime() >= dateFrom.getTime(),
    )
    const holdCancellations =
      !confirmCancellations &&
      plan.toDelete.length > 0 &&
      (bookings.length === 0 ||
        (plan.toDelete.length > UNQUESTIONED_CANCELLATIONS &&
          plan.toDelete.length * 2 > upcoming.length))

    if (holdCancellations) {
      this.logger.error(
        `The Court of Appeals' agenda lists ${bookings.length} bookings and would cancel ${plan.toDelete.length} of the ${upcoming.length} sessions booked from it, not cancelling them unless confirmed`,
      )
    }

    const toDelete = holdCancellations ? [] : plan.toDelete

    // A session that stays on one appeal keeps its booking id, so the
    // booking cannot be stored on another yet
    const heldBookingIds = new Set(
      holdCancellations
        ? plan.toDelete.map(({ session }) => session.bookingId)
        : [],
    )
    const toCreate = plan.toCreate.filter(
      ({ booked }) => !heldBookingIds.has(booked.bookingId),
    )

    const result: CourtAgendaSyncResult = {
      created: 0,
      adopted: 0,
      updated: 0,
      deleted: 0,
      skipped: plan.skipped.length,
      failed: 0,
    }
    const count = (
      kind: 'created' | 'adopted' | 'updated' | 'deleted',
      stored: boolean,
    ) => (stored ? result[kind]++ : result.failed++)
    const notification = (
      session: { caseId: string; appealCaseId: string },
      body: Message['body'],
    ): Message => ({
      type: MessageType.APPEAL_CASE_NOTIFICATION,
      caseId: session.caseId,
      elementId: session.appealCaseId,
      body,
    })

    // Deletes go first: a booking that moved to another appeal is deleted
    // from the old one before it is created on the new one, and a booking
    // id can only be stored once
    for (const { session, notify } of toDelete) {
      count(
        'deleted',
        await this.applyChange(
          `delete appeal court session ${session.id}`,
          transaction,
          async (transaction) => {
            await this.appealCourtSessionRepositoryService.delete(
              session.id,
              session.appealCaseId,
              { transaction },
            )

            return notify
              ? notification(session, {
                  type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CANCELLED,
                  appealCourtSession: {
                    sessionType: session.sessionType,
                    sessionDate: session.sessionDate,
                    courtRoom: session.courtRoom ?? undefined,
                  },
                })
              : undefined
          },
        ),
      )
    }

    for (const { session, booked } of plan.toAdopt) {
      count(
        'adopted',
        await this.applyChange(
          `tie appeal court session ${session.id} to booking ${booked.bookingId}`,
          transaction,
          async (transaction) => {
            await this.appealCourtSessionRepositoryService.update(
              session.id,
              session.appealCaseId,
              {
                bookingId: booked.bookingId,
                ...(booked.courtRoom !== null && {
                  courtRoom: booked.courtRoom,
                }),
              },
              { transaction },
            )

            // The parties were told when the session was entered
            return undefined
          },
        ),
      )
    }

    for (const { session, booked, notify, markScheduled } of plan.toUpdate) {
      count(
        'updated',
        await this.applyChange(
          `update appeal court session ${session.id}`,
          transaction,
          async (transaction) => {
            await this.appealCourtSessionRepositoryService.update(
              session.id,
              session.appealCaseId,
              {
                sessionType: booked.sessionType,
                sessionDate: booked.sessionDate,
                ...(booked.courtRoom !== null && {
                  courtRoom: booked.courtRoom,
                }),
              },
              { transaction },
            )

            if (markScheduled) {
              await this.markScheduled(session.appealCaseId, transaction)
            }

            return notify
              ? notification(session, {
                  type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CHANGED,
                  appealCourtSessionId: session.id,
                })
              : undefined
          },
        ),
      )
    }

    for (const { booked, notify, markScheduled } of toCreate) {
      count(
        'created',
        await this.applyChange(
          `create an appeal court session for booking ${booked.bookingId}`,
          transaction,
          async (transaction) => {
            const session =
              await this.appealCourtSessionRepositoryService.create(booked, {
                transaction,
              })

            if (markScheduled) {
              await this.markScheduled(booked.appealCaseId, transaction)
            }

            return notify
              ? notification(booked, {
                  type: AppealCaseNotificationType.APPEAL_COURT_SESSION_BOOKED,
                  appealCourtSessionId: session.id,
                })
              : undefined
          },
        ),
      )
    }

    this.logger.info(
      `Synced the Court of Appeals' agenda: ${result.created} sessions created, ${result.adopted} tied to their booking, ${result.updated} updated, ${result.deleted} deleted, ${result.failed} failed and ${result.skipped} bookings skipped`,
    )

    return result
  }
}
