import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithCivilClaimantSpokesperson', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const civilClaimant = {
    id: uuid(),
    nationalId: uuid(),
    name: 'Brotaþoli Prófsdóttir',
  }
  const spokesperson = {
    nationalId: uuid(),
    name: 'Lögmaður Prófsson',
    isLawyer: true,
    practice: 'Lögmannsstofan Prófun',
    phoneNumber: '0000001',
    email: 'logmadur@dummy.dd',
  }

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

  describe('the victim has a lawyer', () => {
    beforeEach(async () => {
      await courtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson(
        user,
        caseId,
        appealCaseNumber,
        civilClaimant,
        spokesperson,
      )
    })

    it('sends the victim and the lawyer to the robot', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - lögmaður brotaþola - 7`,
          text: JSON.stringify({
            type: 'Brotaþoli',
            nationalId: civilClaimant.nationalId,
            name: civilClaimant.name,
            lawyerNationalId: spokesperson.nationalId,
            lawyerName: spokesperson.name,
            lawyerTitle: 'lögmaður',
            lawyerPractice: spokesperson.practice,
            lawyerPhoneNumber: spokesperson.phoneNumber,
            lawyerEmail: spokesperson.email,
          }),
        }),
      )
    })

    it('logs the email as the civil claimant spokesperson of a verdict appeal', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_CIVIL_CLAIMANT_SPOKESPERSON',
        caseId,
        elementId: civilClaimant.id,
      })
    })
  })

  it('sends a legal rights protector with the missing values left out', async () => {
    await courtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson(
      user,
      caseId,
      appealCaseNumber,
      civilClaimant,
      {
        nationalId: spokesperson.nationalId,
        name: spokesperson.name,
        isLawyer: false,
        practice: undefined,
        phoneNumber: null,
        email: null,
      } as unknown as typeof spokesperson,
    )

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - réttargæslumaður brotaþola - 7`,
        text: JSON.stringify({
          type: 'Brotaþoli',
          nationalId: civilClaimant.nationalId,
          name: civilClaimant.name,
          lawyerNationalId: spokesperson.nationalId,
          lawyerName: spokesperson.name,
          lawyerTitle: 'réttargæslumaður',
        }),
      }),
    )
  })

  describe('sending fails', () => {
    const error = new Error('Some error')
    let thrown: unknown

    beforeEach(async () => {
      ;(emailService.sendEmail as jest.Mock).mockRejectedValueOnce(error)

      try {
        await courtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson(
          user,
          caseId,
          appealCaseNumber,
          civilClaimant,
          spokesperson,
        )
      } catch (caught) {
        thrown = caught
      }
    })

    it('posts an error event and rethrows', () => {
      expect(eventService.postErrorEvent).toHaveBeenCalledWith(
        'Failed to update verdict appeal case with civil claimant spokesperson',
        expect.objectContaining({
          caseId,
          appealCaseNumber,
          civilClaimantId: civilClaimant.id,
        }),
        error,
      )
      expect(thrown).toBe(error)
    })
  })
})
