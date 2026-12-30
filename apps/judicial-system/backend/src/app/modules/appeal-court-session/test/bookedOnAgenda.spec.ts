import { Transaction } from 'sequelize'

import { BadRequestException } from '@nestjs/common'

import type { Logger } from '@judicial/logging'

import type { User } from '@judicial/judicial-system/types'

import type {
  AppealCase,
  AppealCourtSession,
  AppealCourtSessionRepositoryService,
  Case,
} from '../../repository'
import { AppealCourtSessionService } from '../appealCourtSession.service'

// A session read from the court's published agenda follows the agenda, so
// the court's users cannot change or cancel it here
describe('AppealCourtSessionService - session booked on the agenda', () => {
  const theCase = { id: 'case-1' } as Case
  const appealCase = { id: 'appeal-1' } as AppealCase
  const session = {
    id: 'session-1',
    bookingId: 'booking-1',
  } as AppealCourtSession
  const user = {} as User
  const transaction = {} as Transaction
  const repository = { update: jest.fn(), delete: jest.fn() }
  const service = new AppealCourtSessionService(
    repository as unknown as AppealCourtSessionRepositoryService,
    { debug: jest.fn() } as unknown as Logger,
  )

  it('refuses to update it', async () => {
    await expect(
      service.update(
        theCase,
        appealCase,
        session,
        { courtRoom: '2' },
        user,
        transaction,
      ),
    ).rejects.toThrow(BadRequestException)

    expect(repository.update).not.toHaveBeenCalled()
  })

  it('refuses to delete it', async () => {
    await expect(
      service.delete(theCase, appealCase, session, user, transaction),
    ).rejects.toThrow(BadRequestException)

    expect(repository.delete).not.toHaveBeenCalled()
  })
})
