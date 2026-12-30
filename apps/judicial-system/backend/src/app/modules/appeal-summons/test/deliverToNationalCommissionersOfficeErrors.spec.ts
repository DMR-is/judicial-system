import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import type { Logger } from '@judicial/logging'

import { AuditTrailService } from '@judicial/judicial-system/audit-trail'
import { User } from '@judicial/judicial-system/types'

import { EventService } from '../../event'
import {
  AppealSummons,
  AppealSummonsRepositoryService,
  Case,
} from '../../repository'
import { AppealSummonsService } from '../appealSummons.service'
import { InternalAppealSummonsController } from '../internalAppealSummons.controller'

// The controller owns the transaction around a delivery, so it is the one
// place that sees every failure, the commit's included, and reports it.
describe('InternalAppealSummonsController - failed delivery to national commissioners office', () => {
  const caseId = uuid()
  const appealSummonsId = uuid()
  const serviceId = uuid()
  const theCase = { id: caseId } as Case
  const summons = {
    id: appealSummonsId,
    services: [{ id: serviceId, appealSummonsId }],
  } as AppealSummons
  const user = { id: uuid() } as User

  let transaction: { commit: jest.Mock; rollback: jest.Mock }
  let deliver: jest.Mock
  let postErrorEvent: jest.Mock
  let controller: InternalAppealSummonsController

  beforeEach(() => {
    transaction = { commit: jest.fn(), rollback: jest.fn() }
    deliver = jest.fn()
    postErrorEvent = jest.fn()

    controller = new InternalAppealSummonsController(
      {
        deliverAppealSummonsToNationalCommissionersOffice: deliver,
      } as unknown as AppealSummonsService,
      {} as AppealSummonsRepositoryService,
      {
        audit: (_userId: string, _action: string, promise: Promise<unknown>) =>
          promise,
      } as unknown as AuditTrailService,
      { postErrorEvent } as unknown as EventService,
      { transaction: async () => transaction } as unknown as Sequelize,
      { error: jest.fn(), debug: jest.fn() } as unknown as Logger,
    )
  })

  const whenDelivering = () =>
    controller.deliverAppealSummonsToNationalCommissionersOffice(
      caseId,
      appealSummonsId,
      serviceId,
      theCase,
      summons,
      { user },
    )

  it('rolls back and reports a failed police call', async () => {
    const error = new Error('LOKE is down')
    deliver.mockRejectedValue(error)

    await expect(whenDelivering()).rejects.toBe(error)

    expect(transaction.rollback).toHaveBeenCalled()
    expect(postErrorEvent).toHaveBeenCalledWith(
      'Villa við að senda áfrýjunarstefnu til RLS',
      { caseId, appealSummonsId, serviceId },
      error,
    )
  })

  it('reports a failed commit without rolling back the finished transaction', async () => {
    const error = new Error('could not serialize access')
    deliver.mockResolvedValue({ delivered: true })
    transaction.commit.mockRejectedValue(error)

    await expect(whenDelivering()).rejects.toBe(error)

    expect(transaction.rollback).not.toHaveBeenCalled()
    expect(postErrorEvent).toHaveBeenCalledWith(
      'Villa við að senda áfrýjunarstefnu til RLS',
      { caseId, appealSummonsId, serviceId },
      error,
    )
  })

  it('does not report a recipient without a national id', async () => {
    deliver.mockRejectedValue(new BadRequestException('National id required'))

    await expect(whenDelivering()).rejects.toBeInstanceOf(BadRequestException)

    expect(postErrorEvent).not.toHaveBeenCalled()
  })
})
