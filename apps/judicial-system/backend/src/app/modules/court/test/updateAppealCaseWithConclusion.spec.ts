import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import {
  AppealCaseRulingDecision,
  AppealCaseType,
  User,
} from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateAppealCaseWithConclusion', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const isCorrection = false
  const appealRulingDecision = AppealCaseRulingDecision.ACCEPTING
  const appealRulingDate = new Date('2026-06-05T09:15:00.000Z')

  let emailService: EmailService
  let robotLogRepositoryService: RobotLogRepositoryService
  let courtService: CourtService

  beforeEach(async () => {
    const module = await createTestingCourtModule()

    emailService = module.emailService
    robotLogRepositoryService = module.robotLogRepositoryService
    courtService = module.courtService
    ;(robotLogRepositoryService.create as jest.Mock).mockResolvedValue({
      id: uuid(),
      seqNumber: 7,
    })
  })

  const send = (appealType: AppealCaseType) =>
    courtService.updateAppealCaseWithConclusion(
      user,
      caseId,
      appealType,
      appealCaseNumber,
      isCorrection,
      appealRulingDecision,
      appealRulingDate,
    )

  const expectedContent = JSON.stringify({
    isCorrection,
    appealRulingDecision,
    appealRulingDate,
  })

  describe('a ruling appeal (kæra)', () => {
    beforeEach(async () => {
      await send(AppealCaseType.RULING)
    })

    it('keeps the subject the robot already knows', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - ${appealCaseNumber} - lyktir - 7`,
          text: expectedContent,
        }),
      )
    })

    it('logs the email as a conclusion', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'APPEAL_CASE_CONCLUSION',
          caseId,
        }),
      )
    })
  })

  describe('a verdict appeal (áfrýjun)', () => {
    beforeEach(async () => {
      await send(AppealCaseType.VERDICT)
    })

    it('says in the subject that the conclusion is of a verdict appeal', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - lyktir - 7`,
          text: expectedContent,
        }),
      )
    })

    it('logs the email as a conclusion', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'APPEAL_CASE_CONCLUSION',
          caseId,
        }),
      )
    })
  })
})
