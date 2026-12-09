import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithProsecution', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseNumber = '100/2026'
  const prosecutor = {
    nationalId: uuid(),
    name: 'Saksóknari Prófsson',
    title: 'saksóknari',
    institutionName: 'Ríkissaksóknari',
    mobileNumber: '0000000',
    email: 'saksoknari@dummy.dd',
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

  describe('a prosecutor is known', () => {
    beforeEach(async () => {
      await courtService.updateVerdictAppealCaseWithProsecution(
        user,
        caseId,
        appealCaseNumber,
        prosecutor,
        true,
      )
    })

    it('sends the prosecution party to the robot', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - ákæruvald - 7`,
          text: JSON.stringify({
            type: 'Ákæruvaldið',
            // eslint-disable-next-line local-rules/disallow-kennitalas
            nationalId: '5301750229',
            name: 'Ríkissaksóknari',
            prosecutorNationalId: prosecutor.nationalId,
            prosecutorName: prosecutor.name,
            prosecutorTitle: prosecutor.title,
            prosecutorInstitution: prosecutor.institutionName,
            prosecutorPhoneNumber: prosecutor.mobileNumber,
            prosecutorEmail: prosecutor.email,
            prosecutionAppealed: true,
          }),
        }),
      )
    })

    it('logs the email as the prosecution of a verdict appeal', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_PROSECUTION',
        caseId,
        elementId: undefined,
      })
    })
  })

  it('sends the prosecution party without a prosecutor', async () => {
    await courtService.updateVerdictAppealCaseWithProsecution(
      user,
      caseId,
      appealCaseNumber,
      undefined,
      false,
    )

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - ákæruvald - 7`,
        text: JSON.stringify({
          type: 'Ákæruvaldið',
          // eslint-disable-next-line local-rules/disallow-kennitalas
          nationalId: '5301750229',
          name: 'Ríkissaksóknari',
          prosecutionAppealed: false,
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
        await courtService.updateVerdictAppealCaseWithProsecution(
          user,
          caseId,
          appealCaseNumber,
          prosecutor,
          true,
        )
      } catch (caught) {
        thrown = caught
      }
    })

    it('posts an error event and rethrows', () => {
      expect(eventService.postErrorEvent).toHaveBeenCalledWith(
        'Failed to update verdict appeal case with prosecution',
        expect.objectContaining({ caseId, appealCaseNumber }),
        error,
      )
      expect(thrown).toBe(error)
    })

    it('leaves the prosecutor out of the error event', () => {
      const [, info] = (eventService.postErrorEvent as jest.Mock).mock.calls[0]

      expect(info).not.toHaveProperty('prosecutorNationalId')
      expect(info).not.toHaveProperty('prosecutorName')
    })
  })
})
