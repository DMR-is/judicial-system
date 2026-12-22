import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { formatDate } from '@judicial/judicial-system/formatters'
import {
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { createTestingAppealVerdictModule } from './createTestingAppealVerdictModule'

import { getTransactionContext, TransactionContext } from '../../../middleware'
import { runInRequestContext } from '../../../test'
import { EventService } from '../../event'
import {
  AppealVerdict,
  AppealVerdictRepositoryService,
  Case,
} from '../../repository'
import { AppealVerdictService } from '../appealVerdict.service'
import { PoliceUpdateAppealVerdictDto } from '../dto/policeUpdateAppealVerdict.dto'

describe('AppealVerdictService - Update police delivery', () => {
  const appealVerdictId = uuid()
  const transaction = {} as Transaction
  const theCase = { id: uuid() } as Case

  const defendantId = uuid()
  const appealVerdict = {
    id: appealVerdictId,
    defendantId,
    externalPoliceDocumentId: 'police-document-id',
  } as AppealVerdict

  let mockAppealVerdictRepositoryService: AppealVerdictRepositoryService
  let mockEventService: EventService
  let appealVerdictService: AppealVerdictService
  let transactionContext: TransactionContext | undefined

  // The police update runs in the request's transaction, which the service
  // registers its announcement with.
  const updatePoliceDelivery = (
    current: AppealVerdict,
    update: PoliceUpdateAppealVerdictDto,
  ) =>
    runInRequestContext(() => {
      transactionContext = getTransactionContext()

      return appealVerdictService.updatePoliceDelivery(
        theCase,
        current,
        update,
        transaction,
      )
    })

  beforeEach(async () => {
    const {
      appealVerdictRepositoryService,
      eventService,
      appealVerdictService: serviceUnderTest,
    } = await createTestingAppealVerdictModule()

    mockAppealVerdictRepositoryService = appealVerdictRepositoryService
    mockEventService = eventService
    appealVerdictService = serviceUnderTest

    const mockPostEvent = mockEventService.postEvent as jest.Mock
    mockPostEvent.mockClear()
  })

  it('persists mapped police delivery fields without inventing appealDate', async () => {
    const update: PoliceUpdateAppealVerdictDto = {
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate: new Date('2026-06-06T10:00:00.000Z'),
      servedBy: 'Lögreglumaður',
      comment: 'Athugasemd',
      deliveredToDefenderNationalId: '0000000000',
      appealDecision: VerdictAppealDecision.POSTPONE,
    }
    const updated = {
      ...appealVerdict,
      ...update,
    } as AppealVerdict

    const mockUpdate = mockAppealVerdictRepositoryService.update as jest.Mock
    mockUpdate.mockResolvedValue(updated)

    const result = await updatePoliceDelivery(appealVerdict, update)

    expect(mockUpdate).toHaveBeenCalledWith(
      appealVerdictId,
      {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate: update.serviceDate,
        servedBy: 'Lögreglumaður',
        comment: 'Athugasemd',
        deliveredToDefenderNationalId: '0000000000',
        appealDecision: VerdictAppealDecision.POSTPONE,
      },
      { transaction },
    )
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty('appealDate')
    expect(result).toBe(updated)

    // The new service status is announced, but only once the transaction has
    // committed.
    expect(mockEventService.postEvent).not.toHaveBeenCalled()

    await Promise.all(
      (transactionContext?.afterCommit ?? []).map((callback) => callback()),
    )

    expect(mockEventService.postEvent).toHaveBeenCalledWith(
      'APPEAL_VERDICT_SERVICE_STATUS',
      theCase,
      {
        Varnaraðili: defendantId,
        Staða: 'Birt persónulega',
        Birt: formatDate(update.serviceDate, 'dd.MM.y HH:mm'),
      },
    )
  })

  it('does not announce an update that leaves the service status as it was', async () => {
    const served = {
      ...appealVerdict,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
    } as AppealVerdict

    const mockUpdate = mockAppealVerdictRepositoryService.update as jest.Mock
    mockUpdate.mockResolvedValue({
      ...served,
      appealDecision: VerdictAppealDecision.ACCEPT,
    })

    await updatePoliceDelivery(served, {
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      appealDecision: VerdictAppealDecision.ACCEPT,
    })

    expect(transactionContext?.afterCommit).toHaveLength(0)
  })
})
