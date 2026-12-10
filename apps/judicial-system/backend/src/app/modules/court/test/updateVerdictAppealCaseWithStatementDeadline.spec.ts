import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService, VerdictAppealStatementDeadline } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithStatementDeadline', () => {
  const user = {
    name: 'Test User',
    institution: { name: 'Landsréttur' },
  } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const deadlineId = uuid()
  const grantedDate = new Date('2026-06-05T09:15:00.000Z')
  const deadline = new Date('2026-06-19T00:00:00.000Z')

  let emailService: EmailService
  let eventService: EventService
  let robotLogRepositoryService: RobotLogRepositoryService
  let courtService: CourtService

  beforeEach(async () => {
    const module = await createTestingCourtModule()

    emailService = module.emailService
    eventService = module.eventService
    robotLogRepositoryService = module.robotLogRepositoryService
    courtService = module.courtService
    ;(robotLogRepositoryService.create as jest.Mock).mockResolvedValue({
      id: uuid(),
      seqNumber: 7,
    })
  })

  const send = (statementDeadline: VerdictAppealStatementDeadline) =>
    courtService.updateVerdictAppealCaseWithStatementDeadline(
      user,
      caseId,
      appealCaseNumber,
      statementDeadline,
    )

  // The robot reads the keys in this order, so the expected text is spelled
  // out rather than built from the input.
  it.each([
    {
      party: 'the prosecution',
      statementDeadline: {
        id: deadlineId,
        grantedTo: 'Ákæruvaldið',
        grantedDate,
        deadline,
        extended: false,
      } as VerdictAppealStatementDeadline,
      text: `{"id":"${deadlineId}","type":"Frestur til að skila greinargerð","grantedTo":"Ákæruvaldið","grantedDate":"2026-06-05T09:15:00.000Z","deadline":"2026-06-19T00:00:00.000Z","extended":false}`,
    },
    {
      party: 'a defendant',
      statementDeadline: {
        id: deadlineId,
        grantedTo: 'Ákærði',
        name: 'Jón Prófari',
        nationalId: '0000000000',
        grantedDate,
        deadline,
        extended: false,
      } as VerdictAppealStatementDeadline,
      text: `{"id":"${deadlineId}","type":"Frestur til að skila greinargerð","grantedTo":"Ákærði","name":"Jón Prófari","nationalId":"0000000000","grantedDate":"2026-06-05T09:15:00.000Z","deadline":"2026-06-19T00:00:00.000Z","extended":false}`,
    },
    {
      party: 'a civil claimant, for an extension',
      statementDeadline: {
        id: deadlineId,
        grantedTo: 'Brotaþoli',
        name: 'Gunna Dæmi',
        nationalId: '0000000000',
        grantedDate,
        deadline,
        extended: true,
      } as VerdictAppealStatementDeadline,
      text: `{"id":"${deadlineId}","type":"Frestur til að skila greinargerð","grantedTo":"Brotaþoli","name":"Gunna Dæmi","nationalId":"0000000000","grantedDate":"2026-06-05T09:15:00.000Z","deadline":"2026-06-19T00:00:00.000Z","extended":true}`,
    },
  ])('sends the deadline of $party', async ({ statementDeadline, text }) => {
    await send(statementDeadline)

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - greinargerðarfrestur - 7`,
        text,
      }),
    )
  })

  it('logs the email against the deadline', async () => {
    await send({
      id: deadlineId,
      grantedTo: 'Ákæruvaldið',
      grantedDate,
      deadline,
      extended: false,
    })

    expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
      type: 'VERDICT_APPEAL_STATEMENT_DEADLINE',
      caseId,
      elementId: deadlineId,
    })
    expect(robotLogRepositoryService.markDelivered).toHaveBeenCalled()
  })

  describe('sending fails', () => {
    const error = new Error('Some error')
    let thrown: unknown

    beforeEach(async () => {
      ;(emailService.sendEmail as jest.Mock).mockRejectedValueOnce(error)

      try {
        await send({
          id: deadlineId,
          grantedTo: 'Ákærði',
          name: 'Jón Prófari',
          nationalId: '0000000000',
          grantedDate,
          deadline,
          extended: true,
        })
      } catch (reason) {
        thrown = reason
      }
    })

    it('posts an error event without the national id and rethrows', () => {
      expect(eventService.postErrorEvent).toHaveBeenCalledWith(
        'Failed to update verdict appeal case with statement deadline',
        {
          caseId,
          actor: 'Test User',
          institution: 'Landsréttur',
          appealCaseNumber,
          statementDeadlineId: deadlineId,
          grantedTo: 'Ákærði',
          grantedDate,
          deadline,
          extended: true,
        },
        error,
      )
      expect(thrown).toBe(error)
      expect(robotLogRepositoryService.markDelivered).not.toHaveBeenCalled()
    })
  })
})
