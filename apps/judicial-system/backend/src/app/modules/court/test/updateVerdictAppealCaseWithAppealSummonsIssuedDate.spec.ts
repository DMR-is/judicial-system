import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithAppealSummonsIssuedDate', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = '100/2026'
  const appealSummonsIssuedDate = new Date('2026-05-20T13:00:00.000Z')

  let emailService: EmailService
  let robotLogRepositoryService: RobotLogRepositoryService
  let eventService: EventService
  let courtService: CourtService

  beforeEach(async () => {
    const module = await createTestingCourtModule()

    emailService = module.emailService
    robotLogRepositoryService = module.robotLogRepositoryService
    eventService = module.eventService
    courtService = module.courtService
    ;(robotLogRepositoryService.create as jest.Mock).mockResolvedValue({
      id: uuid(),
      seqNumber: 7,
    })
  })

  describe('appeal summons issued date sent', () => {
    beforeEach(async () => {
      await courtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate(
        user,
        caseId,
        appealCaseId,
        appealCaseNumber,
        appealSummonsIssuedDate,
      )
    })

    it('sends the appeal summons issued date to the robot', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - dagsetning - 7`,
          text: JSON.stringify({
            appealSummonsIssuedDate: '2026-05-20T13:00:00.000Z',
          }),
        }),
      )
    })

    it('logs the email against the appeal case', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_CASE_APPEAL_SUMMONS_ISSUED_DATE',
        caseId,
        elementId: appealCaseId,
      })
    })
  })

  it('posts an error event and rethrows when sending fails', async () => {
    const error = new Error('Some error')
    ;(emailService.sendEmail as jest.Mock).mockRejectedValueOnce(error)

    await expect(
      courtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate(
        user,
        caseId,
        appealCaseId,
        appealCaseNumber,
        appealSummonsIssuedDate,
      ),
    ).rejects.toThrow('Some error')

    expect(eventService.postErrorEvent).toHaveBeenCalledWith(
      'Failed to update verdict appeal case with appeal summons issued date',
      {
        caseId,
        actor: user.name,
        institution: undefined,
        appealCaseId,
        appealCaseNumber,
        appealSummonsIssuedDate,
      },
      error,
    )
  })
})
