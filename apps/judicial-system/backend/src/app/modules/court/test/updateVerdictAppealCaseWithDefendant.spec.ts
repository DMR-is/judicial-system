import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithDefendant', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const defendant = {
    id: uuid(),
    nationalId: '0000000000',
    name: 'Ákærði Prófsson',
  }
  const defender = {
    nationalId: '0000000000',
    name: 'Verjandi Prófsson',
    practice: 'Lögmannsstofan Prófun',
    phoneNumber: '0000000',
    email: 'verjandi@dummy.dd',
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

  describe('the defendant has a defender', () => {
    beforeEach(async () => {
      await courtService.updateVerdictAppealCaseWithDefendant(
        user,
        caseId,
        appealCaseNumber,
        defendant,
        defender,
        true,
      )
    })

    it('sends the defendant and their defender to the robot', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - verjandi varnaraðila - 7`,
          text: JSON.stringify({
            type: 'Ákærði',
            nationalId: defendant.nationalId,
            name: defendant.name,
            defenderNationalId: defender.nationalId,
            defenderName: defender.name,
            defenderTitle: 'lögmaður',
            defenderPractice: defender.practice,
            defenderPhoneNumber: defender.phoneNumber,
            defenderEmail: defender.email,
            defendantAppealed: true,
          }),
        }),
      )
    })

    it('logs the email as the defendant of a verdict appeal', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_DEFENDANT',
        caseId,
        elementId: defendant.id,
      })
    })
  })

  it('leaves out what is not known of the defender', async () => {
    await courtService.updateVerdictAppealCaseWithDefendant(
      user,
      caseId,
      appealCaseNumber,
      defendant,
      { name: defender.name, email: defender.email },
      false,
    )

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: JSON.stringify({
          type: 'Ákærði',
          nationalId: defendant.nationalId,
          name: defendant.name,
          defenderName: defender.name,
          defenderTitle: 'lögmaður',
          defenderEmail: defender.email,
          defendantAppealed: false,
        }),
      }),
    )
  })

  it('sends the defendant without a defender', async () => {
    await courtService.updateVerdictAppealCaseWithDefendant(
      user,
      caseId,
      appealCaseNumber,
      defendant,
      undefined,
      false,
    )

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - verjandi varnaraðila - 7`,
        text: JSON.stringify({
          type: 'Ákærði',
          nationalId: defendant.nationalId,
          name: defendant.name,
          defendantAppealed: false,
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
        await courtService.updateVerdictAppealCaseWithDefendant(
          user,
          caseId,
          appealCaseNumber,
          defendant,
          defender,
          true,
        )
      } catch (caught) {
        thrown = caught
      }
    })

    it('posts an error event and rethrows', () => {
      expect(eventService.postErrorEvent).toHaveBeenCalledWith(
        'Failed to update verdict appeal case with defendant',
        expect.objectContaining({
          caseId,
          appealCaseNumber,
          defendantId: defendant.id,
        }),
        error,
      )
      expect(thrown).toBe(error)
    })

    it('keeps the defender out of the error event', () => {
      const [, info] = (eventService.postErrorEvent as jest.Mock).mock.calls[0]

      expect(info).not.toHaveProperty('defenderNationalId')
      expect(info).not.toHaveProperty('defenderName')
    })
  })
})
