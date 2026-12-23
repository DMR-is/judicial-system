import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { BadGatewayException } from '@nestjs/common'

import type { Logger } from '@judicial/logging'

import type {
  CourtAgendaBooking,
  CourtPublicationsClientService,
} from '@judicial/judicial-system/court-publications-client'
import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCourtSessionType,
  VerdictAppealStatus,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../../middleware/queueMessagesAfterCommit'
import { runInRequestContext } from '../../../test'
import type {
  AppealCaseRepositoryService,
  AppealCourtSession,
  AppealCourtSessionRepositoryService,
} from '../../repository'
import { CourtAgendaService } from '../courtAgenda.service'

jest.mock('../../../middleware/queueMessagesAfterCommit')

const DAY = 24 * 60 * 60 * 1000

describe('CourtAgendaService - Sync the Court of Appeals agenda', () => {
  const from = new Date()
  const tomorrow = new Date(from.getTime() + DAY)
  const nextWeek = new Date(from.getTime() + 7 * DAY)
  const transaction = {} as Transaction
  const savepoint = {} as Transaction

  const booking = (bookingId: string, startsAt: Date): CourtAgendaBooking => ({
    bookingId,
    caseNumber: '12/2026',
    bookingType: 'Aðalmeðferð',
    startsAt,
    courtRoom: 'Salur 1',
    judges: [],
    lawyers: [],
  })

  const session = (id: string, bookingId: string) =>
    ({
      id,
      caseId: 'case-1',
      appealCaseId: 'appeal-1',
      bookingId,
      sessionType: AppealCourtSessionType.MAIN_HEARING,
      sessionDate: tomorrow,
      courtRoom: 'Salur 1',
    } as AppealCourtSession)

  const message = (body: object) => ({
    type: MessageType.APPEAL_CASE_NOTIFICATION,
    caseId: 'case-1',
    elementId: 'appeal-1',
    body,
  })

  const mockQueueMessagesAfterCommit = queueMessagesAfterCommit as jest.Mock
  const getPublishedBookings = jest.fn()
  const findOpenVerdictAppealsByAppealCaseNumbers = jest.fn()
  const findByIds = jest.fn()
  const findBookedOnAgenda = jest.fn()
  const findEnteredByHand = jest.fn()
  const updateAppealCase = jest.fn()
  const create = jest.fn()
  const update = jest.fn()
  const remove = jest.fn()
  const mockTransaction = jest.fn()
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  let sync: (
    confirmCancellations?: boolean,
  ) => ReturnType<CourtAgendaService['syncCourtOfAppealsAgenda']>

  beforeEach(() => {
    jest.resetAllMocks()

    const appeal = {
      id: 'appeal-1',
      caseId: 'case-1',
      appealCaseNumber: '12/2026',
      appealState: AppealCaseState.RECEIVED,
    }
    findOpenVerdictAppealsByAppealCaseNumbers.mockResolvedValue([appeal])
    findByIds.mockResolvedValue([appeal])
    findBookedOnAgenda.mockResolvedValue([])
    findEnteredByHand.mockResolvedValue([])
    create.mockResolvedValue({ id: 'created-session' })

    // Called bare for the request's transaction, and with a callback for
    // the savepoint around each change
    mockTransaction.mockImplementation(
      async (
        options?: { transaction: Transaction },
        work?: (transaction: Transaction) => Promise<unknown>,
      ) => (work ? work(savepoint) : transaction),
    )

    const service = new CourtAgendaService(
      { getPublishedBookings } as unknown as CourtPublicationsClientService,
      {
        findOpenVerdictAppealsByAppealCaseNumbers,
        findByIds,
        update: updateAppealCase,
      } as unknown as AppealCaseRepositoryService,
      {
        findBookedOnAgenda,
        findEnteredByHand,
        create,
        update,
        delete: remove,
      } as unknown as AppealCourtSessionRepositoryService,
      { transaction: mockTransaction } as unknown as Sequelize,
      logger as unknown as Logger,
    )

    sync = (confirmCancellations) =>
      runInRequestContext(() =>
        service.syncCourtOfAppealsAgenda(from, confirmCancellations),
      )
  })

  it('stores what changed on the agenda and tells the parties', async () => {
    getPublishedBookings.mockResolvedValue([
      booking('new', tomorrow),
      booking('moved', nextWeek),
    ])
    findBookedOnAgenda.mockResolvedValue([
      session('moved-session', 'moved'),
      session('gone-session', 'gone'),
    ])

    const result = await sync()

    expect(result).toEqual({
      created: 1,
      adopted: 0,
      updated: 1,
      deleted: 1,
      skipped: 0,
      failed: 0,
    })
    expect(findOpenVerdictAppealsByAppealCaseNumbers).toHaveBeenCalledWith(
      ['12/2026'],
      { transaction },
    )
    expect(findBookedOnAgenda).toHaveBeenCalledWith(from, ['new', 'moved'], {
      transaction,
    })
    expect(remove).toHaveBeenCalledWith('gone-session', 'appeal-1', {
      transaction: savepoint,
    })
    expect(update).toHaveBeenCalledWith(
      'moved-session',
      'appeal-1',
      {
        sessionType: AppealCourtSessionType.MAIN_HEARING,
        sessionDate: nextWeek,
        courtRoom: 'Salur 1',
      },
      { transaction: savepoint },
    )
    expect(create).toHaveBeenCalledWith(
      {
        bookingId: 'new',
        caseId: 'case-1',
        appealCaseId: 'appeal-1',
        sessionType: AppealCourtSessionType.MAIN_HEARING,
        sessionDate: tomorrow,
        courtRoom: 'Salur 1',
      },
      { transaction: savepoint },
    )
    // The appeal goes on the calendar, as when a session is booked by hand
    expect(updateAppealCase).toHaveBeenCalledWith(
      'appeal-1',
      { verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED },
      { transaction: savepoint },
    )
    expect(mockQueueMessagesAfterCommit.mock.calls).toEqual([
      [
        message({
          type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CANCELLED,
          appealCourtSession: {
            sessionType: AppealCourtSessionType.MAIN_HEARING,
            sessionDate: tomorrow,
            courtRoom: 'Salur 1',
          },
        }),
      ],
      [
        message({
          type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CHANGED,
          appealCourtSessionId: 'moved-session',
        }),
      ],
      [
        message({
          type: AppealCaseNotificationType.APPEAL_COURT_SESSION_BOOKED,
          appealCourtSessionId: 'created-session',
        }),
      ],
    ])
  })

  it('carries on past a change that cannot be stored', async () => {
    getPublishedBookings.mockResolvedValue([
      booking('new', tomorrow),
      booking('moved', nextWeek),
    ])
    findBookedOnAgenda.mockResolvedValue([session('moved-session', 'moved')])
    update.mockRejectedValue(new Error('The session is gone'))

    const result = await sync()

    expect(result).toEqual({
      created: 1,
      adopted: 0,
      updated: 0,
      deleted: 0,
      skipped: 0,
      failed: 1,
    })
    expect(mockQueueMessagesAfterCommit.mock.calls).toEqual([
      [
        message({
          type: AppealCaseNotificationType.APPEAL_COURT_SESSION_BOOKED,
          appealCourtSessionId: 'created-session',
        }),
      ],
    ])
    expect(logger.error).toHaveBeenCalled()
  })

  it('reads the agenda before it opens a transaction', async () => {
    getPublishedBookings.mockRejectedValue(new BadGatewayException())

    await expect(sync()).rejects.toThrow(BadGatewayException)

    expect(mockTransaction).not.toHaveBeenCalled()
    expect(mockQueueMessagesAfterCommit).not.toHaveBeenCalled()
  })

  it('cancels nothing when the agenda comes back empty', async () => {
    getPublishedBookings.mockResolvedValue([])
    findBookedOnAgenda.mockResolvedValue([session('session-1', 'booking-1')])

    const result = await sync()

    expect(result.deleted).toBe(0)
    expect(remove).not.toHaveBeenCalled()
    expect(mockQueueMessagesAfterCommit).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  it('holds back cancelling most of what is booked, but books', async () => {
    getPublishedBookings.mockResolvedValue([booking('new', tomorrow)])
    findBookedOnAgenda.mockResolvedValue(
      [1, 2, 3, 4, 5, 6].map((n) => session(`session-${n}`, `gone-${n}`)),
    )

    const result = await sync()

    expect(result).toEqual({
      created: 1,
      adopted: 0,
      updated: 0,
      deleted: 0,
      skipped: 0,
      failed: 0,
    })
    expect(remove).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  it('cancels what was held back once a person confirms it', async () => {
    getPublishedBookings.mockResolvedValue([])
    findBookedOnAgenda.mockResolvedValue([session('session-1', 'booking-1')])

    const result = await sync(true)

    expect(result.deleted).toBe(1)
    expect(remove).toHaveBeenCalledWith('session-1', 'appeal-1', {
      transaction: savepoint,
    })
  })

  it('ties a session entered by hand to its booking without a mail', async () => {
    getPublishedBookings.mockResolvedValue([booking('booked', tomorrow)])
    findEnteredByHand.mockResolvedValue([
      { ...session('by-hand', 'none'), bookingId: undefined },
    ])

    const result = await sync()

    expect(result.adopted).toBe(1)
    expect(findEnteredByHand).toHaveBeenCalledWith(['appeal-1'], {
      transaction,
    })
    expect(update).toHaveBeenCalledWith(
      'by-hand',
      'appeal-1',
      { bookingId: 'booked', courtRoom: 'Salur 1' },
      { transaction: savepoint },
    )
    expect(create).not.toHaveBeenCalled()
    expect(mockQueueMessagesAfterCommit).not.toHaveBeenCalled()
  })

  it('keeps a room entered by hand when the booking names none', async () => {
    getPublishedBookings.mockResolvedValue([
      { ...booking('booked', tomorrow), courtRoom: undefined },
    ])
    findEnteredByHand.mockResolvedValue([
      { ...session('by-hand', 'none'), bookingId: undefined },
    ])

    await sync()

    expect(update).toHaveBeenCalledWith(
      'by-hand',
      'appeal-1',
      { bookingId: 'booked' },
      { transaction: savepoint },
    )
  })
})
