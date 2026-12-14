import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { AppealCaseType, User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateAppealCaseWithAssignedRoles', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const appealAssistantNationalId = '0000000001'
  const appealAssistantName = 'Aðstoðarmaður Prófsson'
  const appealJudges = [
    { nationalId: '0000000002', name: 'Dómari Eins' },
    { nationalId: '0000000003', name: 'Dómari Tveggja' },
    { nationalId: '0000000004', name: 'Dómari Þriggja' },
  ]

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
    courtService.updateAppealCaseWithAssignedRoles(
      user,
      caseId,
      appealType,
      appealCaseNumber,
      appealAssistantNationalId,
      appealAssistantName,
      appealJudges,
    )

  const expectedContent = JSON.stringify({
    appealAssistantNationalId,
    appealAssistantName,
    appealJudge1NationalId: '0000000002',
    appealJudge1Name: 'Dómari Eins',
    appealJudge2NationalId: '0000000003',
    appealJudge2Name: 'Dómari Tveggja',
    appealJudge3NationalId: '0000000004',
    appealJudge3Name: 'Dómari Þriggja',
  })

  describe('a ruling appeal (kæra)', () => {
    beforeEach(async () => {
      await send(AppealCaseType.RULING)
    })

    it('keeps the subject the robot already knows', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - ${appealCaseNumber} - aðilar - 7`,
          text: expectedContent,
        }),
      )
    })

    it('logs the email as assigned roles', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'APPEAL_CASE_ASSIGNED_ROLES',
          caseId,
        }),
      )
    })
  })

  describe('a verdict appeal (áfrýjun)', () => {
    beforeEach(async () => {
      await send(AppealCaseType.VERDICT)
    })

    it('says in the subject that the roles are of a verdict appeal', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - aðilar - 7`,
          text: expectedContent,
        }),
      )
    })

    it('logs the email as assigned roles', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'APPEAL_CASE_ASSIGNED_ROLES',
          caseId,
        }),
      )
    })
  })
})
