import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { User } from '@judicial/judicial-system/types'

import { createTestingCourtModule } from './createTestingCourtModule'

import { EventService } from '../../event'
import { RobotLogRepositoryService } from '../../repository'
import { CourtService } from '../court.service'

describe('CourtService - updateVerdictAppealCaseWithDistrictCourtInfo', () => {
  const user = { name: 'Test User' } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = '100/2026'
  const districtCourtInfo = {
    districtCourtName: 'Héraðsdómur Reykjavíkur',
    districtCourtJudgeName: 'Dómari Dómarason',
    districtCourtJudgeEmail: 'domari@omnitrix.is',
    districtCourtCaseNumber: 'S-123/2026',
    districtCourtRulingDate: new Date('2026-05-20T13:00:00.000Z'),
  }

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

  describe('all district court facts known', () => {
    beforeEach(async () => {
      await courtService.updateVerdictAppealCaseWithDistrictCourtInfo(
        user,
        caseId,
        appealCaseId,
        appealCaseNumber,
        districtCourtInfo,
      )
    })

    it('sends the district court facts to the robot', () => {
      expect(emailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: `Landsréttur - áfrýjun - ${appealCaseNumber} - upplýsingar - 7`,
          text: JSON.stringify({
            districtCourtName: 'Héraðsdómur Reykjavíkur',
            districtCourtJudgeName: 'Dómari Dómarason',
            districtCourtJudgeEmail: 'domari@omnitrix.is',
            districtCourtCaseNumber: 'S-123/2026',
            districtCourtRulingDate: '2026-05-20T13:00:00.000Z',
          }),
        }),
      )
    })

    it('logs the email against the appeal case', () => {
      expect(robotLogRepositoryService.create).toHaveBeenCalledWith({
        type: 'VERDICT_APPEAL_CASE_DISTRICT_COURT_INFO',
        caseId,
        elementId: appealCaseId,
      })
    })
  })

  it('leaves out the facts that are not known', async () => {
    await courtService.updateVerdictAppealCaseWithDistrictCourtInfo(
      user,
      caseId,
      appealCaseId,
      appealCaseNumber,
      { districtCourtName: 'Héraðsdómur Reykjavíkur' },
    )

    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: JSON.stringify({ districtCourtName: 'Héraðsdómur Reykjavíkur' }),
      }),
    )
  })

  it('posts an error event and rethrows when sending fails', async () => {
    const error = new Error('Some error')
    ;(emailService.sendEmail as jest.Mock).mockRejectedValueOnce(error)

    await expect(
      courtService.updateVerdictAppealCaseWithDistrictCourtInfo(
        user,
        caseId,
        appealCaseId,
        appealCaseNumber,
        districtCourtInfo,
      ),
    ).rejects.toThrow('Some error')

    expect(eventService.postErrorEvent).toHaveBeenCalledWith(
      'Failed to update verdict appeal case with district court info',
      {
        caseId,
        actor: user.name,
        institution: undefined,
        appealCaseId,
        appealCaseNumber,
        ...districtCourtInfo,
      },
      error,
    )
  })
})
