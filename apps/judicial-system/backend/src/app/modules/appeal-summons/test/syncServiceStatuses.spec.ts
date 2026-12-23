import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { formatDate } from '@judicial/judicial-system/formatters'
import { MessageType } from '@judicial/judicial-system/message'
import {
  InstitutionType,
  User,
  UserRole,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { createTestingAppealSummonsModule } from './createTestingAppealSummonsModule'

import {
  getTransactionContext,
  queueMessagesAfterCommit,
  TransactionContext,
} from '../../../middleware'
import { runInRequestContext } from '../../../test'
import { EventService } from '../../event'
import { PoliceService } from '../../police'
import {
  AppealCase,
  AppealCaseRepositoryService,
  AppealSummons,
  AppealSummonsRepositoryService,
  AppealSummonsServiceRecipient,
  Case,
} from '../../repository'
import { AppealSummonsController } from '../appealSummons.controller'

jest.mock('../../../middleware/queueMessagesAfterCommit')

describe('AppealSummonsController - Sync service statuses', () => {
  const caseId = uuid()
  const summonsId = uuid()
  const serviceId = uuid()
  const policeDocumentId = 'police-document-id'
  const user = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    nationalId: '0000009999',
    name: 'Skrifstofa',
    title: 'fulltrúi',
    institution: {
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      name: 'Ríkissaksóknari',
    },
  } as User

  const waitingService = {
    id: serviceId,
    appealSummonsId: summonsId,
    defendantId: uuid(),
    sentToServiceDate: new Date('2026-06-05T09:20:00.000Z'),
    externalPoliceDocumentId: policeDocumentId,
  } as AppealSummonsServiceRecipient

  const summons = {
    id: summonsId,
    caseId,
    services: [waitingService],
  } as AppealSummons

  const theCase = {
    id: caseId,
    verdictAppealCase: {
      id: uuid(),
      appealSummonses: [summons],
    } as AppealCase,
  } as Case

  let mockAppealSummonsRepositoryService: AppealSummonsRepositoryService
  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockPoliceService: PoliceService
  let mockEventService: EventService
  let transactionContext: TransactionContext | undefined
  let mockSequelize: Sequelize
  let transaction: Transaction
  let appealSummonsController: AppealSummonsController

  const syncServiceStatuses = (caseToSync: Case) =>
    runInRequestContext(() => {
      transactionContext = getTransactionContext()

      return appealSummonsController.syncServiceStatuses(
        caseId,
        caseToSync,
        user,
      )
    })

  beforeEach(async () => {
    const {
      appealSummonsRepositoryService,
      appealCaseRepositoryService,
      policeService,
      eventService,
      sequelize,
      appealSummonsController: controller,
    } = await createTestingAppealSummonsModule()

    mockEventService = eventService

    const mockPostEvent = mockEventService.postEvent as jest.Mock
    mockPostEvent.mockClear()
    ;(queueMessagesAfterCommit as jest.Mock).mockClear()

    mockAppealSummonsRepositoryService = appealSummonsRepositoryService
    mockAppealCaseRepositoryService = appealCaseRepositoryService
    ;(
      mockAppealCaseRepositoryService.findVerdictAppealByCaseId as jest.Mock
    ).mockResolvedValue(theCase.verdictAppealCase)
    mockPoliceService = policeService
    mockSequelize = sequelize
    appealSummonsController = controller

    transaction = {} as Transaction
    const mockTransaction = mockSequelize.transaction as jest.Mock
    mockTransaction.mockResolvedValue(transaction)
  })

  it('updates waiting service rows when LOKE reports a change', async () => {
    const serviceDate = new Date('2026-06-06T10:00:00.000Z')
    const updatedService = {
      ...waitingService,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
      servedBy: 'Lögreglumaður',
    } as AppealSummonsServiceRecipient

    const mockGetStatus =
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    mockGetStatus.mockResolvedValue({
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
      servedBy: 'Lögreglumaður',
    })

    const reloadedSummons = {
      ...summons,
      services: [updatedService],
    } as AppealSummons

    const mockUpdate =
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock
    mockUpdate.mockResolvedValue(updatedService)

    const mockFind =
      mockAppealSummonsRepositoryService.findByIdAndCaseId as jest.Mock
    mockFind.mockResolvedValue(reloadedSummons)

    const result = await syncServiceStatuses(theCase)

    expect(mockGetStatus).toHaveBeenCalledWith(policeDocumentId, user)
    expect(mockUpdate).toHaveBeenCalledWith(
      serviceId,
      summonsId,
      {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate,
        servedBy: 'Lögreglumaður',
        comment: undefined,
      },
      { transaction },
    )
    expect(mockFind).toHaveBeenCalledWith(summonsId, caseId, { transaction })
    expect(result).toEqual([reloadedSummons])

    await Promise.all(
      (transactionContext?.afterCommit ?? []).map((callback) => callback()),
    )

    expect(mockEventService.postEvent).toHaveBeenCalledWith(
      'APPEAL_SUMMONS_SERVICE_STATUS',
      theCase,
      {
        Varnaraðili: waitingService.defendantId,
        Staða: 'Birt persónulega',
        Birt: formatDate(serviceDate, 'dd.MM.y HH:mm'),
      },
    )
  })

  it('queues the service certificate of the newly served recipient only', async () => {
    const appealCaseId = uuid()
    const serviceDate = new Date('2026-06-06T10:00:00.000Z')
    const servedEarlier = {
      id: uuid(),
      appealSummonsId: summonsId,
      defendantId: uuid(),
      externalPoliceDocumentId: 'other-police-document-id',
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
    } as AppealSummonsServiceRecipient
    const sentSummons = {
      ...summons,
      sentToCourtOfAppealsDate: new Date(),
      services: [servedEarlier, waitingService],
    } as AppealSummons
    const updatedService = {
      ...waitingService,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
    } as AppealSummonsServiceRecipient

    ;(
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    ).mockResolvedValue({
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
    })
    ;(
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock
    ).mockResolvedValue(updatedService)
    ;(
      mockAppealSummonsRepositoryService.findByIdAndCaseId as jest.Mock
    ).mockResolvedValue({
      ...sentSummons,
      services: [servedEarlier, updatedService],
    })

    const appealCase = {
      id: appealCaseId,
      appealCaseNumber: '100/2026',
      appealSummonses: [sentSummons],
    } as AppealCase

    ;(
      mockAppealCaseRepositoryService.findVerdictAppealByCaseId as jest.Mock
    ).mockResolvedValue(appealCase)

    await syncServiceStatuses({
      id: caseId,
      verdictAppealCase: appealCase,
    } as Case)

    expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
      [
        {
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS_SERVICE_CERTIFICATE,
          user,
          caseId,
          elementId: [appealCaseId, summonsId, serviceId],
        },
      ],
    ])
  })

  it('queues the service certificate when the case number is registered during the LOKE round-trip', async () => {
    const appealCaseId = uuid()
    const serviceDate = new Date('2026-06-06T10:00:00.000Z')
    const sentSummons = {
      ...summons,
      sentToCourtOfAppealsDate: new Date('2026-06-08T10:00:00.000Z'),
    } as AppealSummons
    const updatedService = {
      ...waitingService,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
    } as AppealSummonsServiceRecipient

    ;(
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    ).mockResolvedValue({
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
    })
    ;(
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock
    ).mockResolvedValue(updatedService)
    ;(
      mockAppealSummonsRepositoryService.findByIdAndCaseId as jest.Mock
    ).mockResolvedValue({ ...sentSummons, services: [updatedService] })
    ;(
      mockAppealCaseRepositoryService.findVerdictAppealByCaseId as jest.Mock
    ).mockResolvedValue({ id: appealCaseId, appealCaseNumber: '100/2026' })

    await syncServiceStatuses({
      id: caseId,
      verdictAppealCase: {
        id: appealCaseId,
        appealSummonses: [sentSummons],
      } as AppealCase,
    } as Case)

    expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
      [
        {
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS_SERVICE_CERTIFICATE,
          user,
          caseId,
          elementId: [appealCaseId, summonsId, serviceId],
        },
      ],
    ])
  })

  it('skips a poll update when the recipient was served during the LOKE round-trip', async () => {
    const serviceDate = new Date('2026-06-06T10:00:00.000Z')

    const mockGetStatus =
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    mockGetStatus.mockResolvedValue({
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
      servedBy: 'Lögreglumaður',
    })

    const mockUpdate =
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock
    mockUpdate.mockResolvedValue(null)

    const mockFind =
      mockAppealSummonsRepositoryService.findByIdAndCaseId as jest.Mock

    const result = await syncServiceStatuses(theCase)

    expect(mockUpdate).toHaveBeenCalledWith(
      serviceId,
      summonsId,
      {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate,
        servedBy: 'Lögreglumaður',
        comment: undefined,
      },
      { transaction },
    )
    expect(mockFind).not.toHaveBeenCalled()
    expect(result).toEqual([])
    expect(transactionContext?.afterCommit).toHaveLength(0)
  })

  it('skips rows that already have a service status', async () => {
    const servedCase = {
      ...theCase,
      verdictAppealCase: {
        ...theCase.verdictAppealCase,
        appealSummonses: [
          {
            ...summons,
            services: [
              {
                ...waitingService,
                serviceStatus: VerdictServiceStatus.IN_PERSON,
                serviceDate: new Date('2026-06-06T10:00:00.000Z'),
              },
            ],
          },
        ],
      },
    } as Case

    const mockGetStatus =
      mockPoliceService.getVerdictDocumentStatus as jest.Mock

    const result = await syncServiceStatuses(servedCase)

    expect(mockGetStatus).not.toHaveBeenCalled()
    expect(result).toEqual([])
  })

  it('returns an empty list when LOKE has nothing new', async () => {
    const mockGetStatus =
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    mockGetStatus.mockResolvedValue({})

    const mockUpdate =
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock

    const result = await syncServiceStatuses(theCase)

    expect(mockGetStatus).toHaveBeenCalledWith(policeDocumentId, user)
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(result).toEqual([])
  })

  it('continues syncing other rows when one LOKE lookup fails', async () => {
    const otherServiceId = uuid()
    const otherPoliceDocumentId = 'other-police-document-id'
    const otherService = {
      id: otherServiceId,
      appealSummonsId: summonsId,
      defendantId: uuid(),
      sentToServiceDate: new Date('2026-06-05T09:20:00.000Z'),
      externalPoliceDocumentId: otherPoliceDocumentId,
    } as AppealSummonsServiceRecipient
    const multiServiceCase = {
      ...theCase,
      verdictAppealCase: {
        ...theCase.verdictAppealCase,
        appealSummonses: [
          {
            ...summons,
            services: [waitingService, otherService],
          },
        ],
      },
    } as Case

    const serviceDate = new Date('2026-06-06T10:00:00.000Z')
    const updatedService = {
      ...otherService,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate,
      servedBy: 'Lögreglumaður',
    } as AppealSummonsServiceRecipient

    const mockGetStatus =
      mockPoliceService.getVerdictDocumentStatus as jest.Mock
    mockGetStatus
      .mockRejectedValueOnce(new Error('LOKE unavailable'))
      .mockResolvedValueOnce({
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate,
        servedBy: 'Lögreglumaður',
      })

    const reloadedSummons = {
      ...summons,
      services: [waitingService, updatedService],
    } as AppealSummons

    const mockUpdate =
      mockAppealSummonsRepositoryService.recordServiceStatusIfUnset as jest.Mock
    mockUpdate.mockResolvedValue(updatedService)

    const mockFind =
      mockAppealSummonsRepositoryService.findByIdAndCaseId as jest.Mock
    mockFind.mockResolvedValue(reloadedSummons)

    const result = await syncServiceStatuses(multiServiceCase)

    expect(mockGetStatus).toHaveBeenCalledTimes(2)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockFind).toHaveBeenCalledWith(summonsId, caseId, { transaction })
    expect(result).toEqual([reloadedSummons])
  })
})
