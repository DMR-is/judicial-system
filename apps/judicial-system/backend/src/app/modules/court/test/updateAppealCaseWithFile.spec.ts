import { Base64 } from 'js-base64'
import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import {
  AppealCaseType,
  CaseFileCategory,
  User,
} from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateAppealCaseWithFile', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const fileId = uuid()
  const appealCaseNumber = '100/2026'
  const name = 'greinargerd.pdf'
  const url = 'https://s3.dummy.dd/greinargerd'
  const dateSent = new Date('2026-06-05T09:15:00.000Z')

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

  const send = (
    appealType: AppealCaseType,
    category: CaseFileCategory | 'APPEAL_SUMMONS',
  ) =>
    courtService.updateAppealCaseWithFile(
      user,
      caseId,
      fileId,
      appealType,
      appealCaseNumber,
      category,
      name,
      url,
      dateSent,
    )

  const expectedContent = (category: string) =>
    JSON.stringify({
      category,
      name,
      dateSent,
      url: Base64.encode(url),
    })

  describe('a ruling appeal (kæra)', () => {
    beforeEach(async () => {
      await send(
        AppealCaseType.RULING,
        CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT,
      )
    })

    it('keeps the subject the robot already knows', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - ${appealCaseNumber} - skjal - 7`,
          text: expectedContent(CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT),
        }),
      )
    })

    it('logs the email as an appeal case file', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'APPEAL_CASE_FILE',
        caseId,
        elementId: fileId,
      })
    })
  })

  describe('a verdict appeal (áfrýjun)', () => {
    beforeEach(async () => {
      await send(
        AppealCaseType.VERDICT,
        CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
      )
    })

    it('says in the subject that the document is of a verdict appeal', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - skjal - 7`,
          text: expectedContent(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION),
        }),
      )
    })

    it('logs the email as a verdict appeal case file', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_CASE_FILE',
        caseId,
        elementId: fileId,
      })
    })
  })

  it('sends an appeal summons with its own category', async () => {
    await send(AppealCaseType.VERDICT, 'APPEAL_SUMMONS')

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - skjal - 7`,
        text: expectedContent('APPEAL_SUMMONS'),
      }),
    )
  })
})
