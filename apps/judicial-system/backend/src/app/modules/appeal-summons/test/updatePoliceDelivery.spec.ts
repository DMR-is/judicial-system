import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { formatDate } from '@judicial/judicial-system/formatters'
import { MessageType } from '@judicial/judicial-system/message'
import { VerdictServiceStatus } from '@judicial/judicial-system/types'

import { createTestingAppealSummonsModule } from './createTestingAppealSummonsModule'

import {
  getTransactionContext,
  queueMessagesAfterCommit,
  TransactionContext,
} from '../../../middleware'
import { runInRequestContext } from '../../../test'
import { EventService } from '../../event'
import {
  AppealSummonsRepositoryService,
  AppealSummonsServiceRecipient,
  Case,
} from '../../repository'
import { AppealSummonsService } from '../appealSummons.service'
import { PoliceUpdateAppealSummonsServiceDto } from '../dto/policeUpdateAppealSummonsService.dto'

jest.mock('../../../middleware/queueMessagesAfterCommit')

describe('AppealSummonsService - Update police delivery', () => {
  const summonsId = uuid()
  const serviceId = uuid()
  const transaction = {} as Transaction
  const theCase = { id: uuid() } as Case

  const civilClaimantId = uuid()
  const service = {
    id: serviceId,
    appealSummonsId: summonsId,
    civilClaimantId,
    externalPoliceDocumentId: 'police-document-id',
  } as AppealSummonsServiceRecipient

  let mockAppealSummonsRepositoryService: AppealSummonsRepositoryService
  let mockEventService: EventService
  let appealSummonsService: AppealSummonsService
  let transactionContext: TransactionContext | undefined

  // The police update runs in the request's transaction, which the service
  // registers its announcement with.
  const updatePoliceDelivery = (
    current: AppealSummonsServiceRecipient,
    update: PoliceUpdateAppealSummonsServiceDto,
    onCase: Case = theCase,
  ) =>
    runInRequestContext(() => {
      transactionContext = getTransactionContext()

      return appealSummonsService.updatePoliceDelivery(
        onCase,
        current,
        update,
        transaction,
      )
    })

  beforeEach(async () => {
    const {
      appealSummonsRepositoryService,
      eventService,
      appealSummonsService: serviceUnderTest,
    } = await createTestingAppealSummonsModule()

    mockAppealSummonsRepositoryService = appealSummonsRepositoryService
    mockEventService = eventService
    appealSummonsService = serviceUnderTest

    const mockPostEvent = mockEventService.postEvent as jest.Mock
    mockPostEvent.mockClear()
    ;(queueMessagesAfterCommit as jest.Mock).mockClear()
  })

  it('persists the mapped police delivery fields on the service row', async () => {
    const update: PoliceUpdateAppealSummonsServiceDto = {
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate: new Date('2026-06-06T10:00:00.000Z'),
      servedBy: 'Lögreglumaður',
      comment: 'Athugasemd',
    }
    const updated = {
      ...service,
      ...update,
    } as AppealSummonsServiceRecipient

    const mockUpdate =
      mockAppealSummonsRepositoryService.updateServiceRecipient as jest.Mock
    mockUpdate.mockResolvedValue(updated)

    const result = await updatePoliceDelivery(service, update)

    expect(mockUpdate).toHaveBeenCalledWith(
      serviceId,
      summonsId,
      {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate: update.serviceDate,
        servedBy: 'Lögreglumaður',
        comment: 'Athugasemd',
      },
      { transaction },
    )
    expect(result).toBe(updated)

    // The new service status is announced, but only once the transaction has
    // committed.
    expect(mockEventService.postEvent).not.toHaveBeenCalled()

    await Promise.all(
      (transactionContext?.afterCommit ?? []).map((callback) => callback()),
    )

    expect(mockEventService.postEvent).toHaveBeenCalledWith(
      'APPEAL_SUMMONS_SERVICE_STATUS',
      theCase,
      {
        Kröfuhafi: civilClaimantId,
        Staða: 'Birt persónulega',
        Birt: formatDate(update.serviceDate, 'dd.MM.y HH:mm'),
      },
    )
  })

  it('does not announce an update that leaves the service status as it was', async () => {
    const served = {
      ...service,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
    } as AppealSummonsServiceRecipient

    const mockUpdate =
      mockAppealSummonsRepositoryService.updateServiceRecipient as jest.Mock
    mockUpdate.mockResolvedValue({ ...served, comment: 'Athugasemd' })

    await updatePoliceDelivery(served, {
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      comment: 'Athugasemd',
    })

    expect(transactionContext?.afterCommit).toHaveLength(0)
  })

  describe('service certificate to the court of appeals robot', () => {
    const appealCaseId = uuid()
    const numberedCase = {
      id: uuid(),
      verdictAppealCase: {
        id: appealCaseId,
        appealCaseNumber: '100/2026',
        appealSummonses: [
          { id: summonsId, sentToCourtOfAppealsDate: new Date() },
        ],
      },
    } as Case

    const served = {
      ...service,
      serviceStatus: VerdictServiceStatus.IN_PERSON,
      serviceDate: new Date('2026-06-06T10:00:00.000Z'),
      servedBy: 'Lögreglumaður',
      comment: 'Athugasemd',
    } as AppealSummonsServiceRecipient

    const certificateMessage = {
      type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS_SERVICE_CERTIFICATE,
      caseId: numberedCase.id,
      elementId: [appealCaseId, summonsId, serviceId],
    }

    it.each([
      ['the recipient is served', service, {}, [[certificateMessage]]],
      [
        'the service date is corrected',
        served,
        { serviceDate: new Date('2026-06-07T10:00:00.000Z') },
        [[certificateMessage]],
      ],
      [
        'the server is corrected',
        served,
        { servedBy: 'Annar lögreglumaður' },
        [[certificateMessage]],
      ],
      [
        'the comment is corrected',
        served,
        { comment: 'Önnur athugasemd' },
        [[certificateMessage]],
      ],
      [
        'the same service is reported again',
        served,
        { serviceDate: new Date('2026-06-06T10:00:00.000Z') },
        [],
      ],
      [
        'the service is corrected to failed',
        served,
        { serviceStatus: VerdictServiceStatus.FAILED },
        [],
      ],
    ])('when %s', async (_, current, changes, expectedCalls) => {
      const updated = { ...served, ...changes } as AppealSummonsServiceRecipient

      ;(
        mockAppealSummonsRepositoryService.updateServiceRecipient as jest.Mock
      ).mockResolvedValue(updated)

      await updatePoliceDelivery(
        current,
        {
          serviceStatus: updated.serviceStatus,
          serviceDate: updated.serviceDate,
          servedBy: updated.servedBy,
          comment: updated.comment,
        },
        numberedCase,
      )

      expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual(
        expectedCalls,
      )
    })
  })
})
