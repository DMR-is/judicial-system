import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'
import { ConfigType } from '@judicial/nest/config'

import {
  AppealCaseNotificationType,
  User,
} from '@judicial/judicial-system/types'

import { createTestingNotificationModule } from '../createTestingNotificationModule'

import {
  AppealCase,
  Case,
  InstitutionContactRepositoryService,
  NotificationRepositoryService,
} from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'
import { notificationModuleConfig } from '../../notification.config'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = () => Promise<Then>

describe('InternalNotificationController - Send district court verdict appeal files sent notifications', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  // The domain has to be one the test whitelist lets through, or the
  // recipient list is silently emptied.
  const publicProsecutorEmail = 'saksoknari@omnitrix.is'

  let mockEmailService: EmailService
  let mockNotificationRepositoryService: NotificationRepositoryService
  let mockInstitutionContactRepositoryService: InstitutionContactRepositoryService
  let mockConfig: ConfigType<typeof notificationModuleConfig>
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const {
      emailService,
      notificationRepositoryService,
      institutionContactRepositoryService,
      notificationConfig,
      internalNotificationController,
    } = await createTestingNotificationModule()

    mockEmailService = emailService
    mockNotificationRepositoryService = notificationRepositoryService
    mockInstitutionContactRepositoryService =
      institutionContactRepositoryService
    mockConfig = notificationConfig

    givenWhenThen = async () => {
      const then = {} as Then

      await internalNotificationController
        .sendAppealCaseNotification(
          caseId,
          appealCaseId,
          {
            id: caseId,
            courtCaseNumber: 'S-390/2026',
            court: { name: 'Héraðsdómur Reykjavíkur' },
          } as Case,
          { id: appealCaseId } as AppealCase,
          {
            user: { id: uuid() } as User,
            type: AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
          },
        )
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  it('tells ríkissaksóknari at the address recorded for the notification', async () => {
    const mockGetInstitutionContact =
      mockInstitutionContactRepositoryService.getInstitutionContact as jest.Mock
    mockGetInstitutionContact.mockImplementation(
      async (institutionId: string, type: AppealCaseNotificationType) =>
        institutionId === mockConfig.publicProsecutorId &&
        type ===
          AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT
          ? publicProsecutorEmail
          : null,
    )

    const then = await givenWhenThen()

    expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(1)
    expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: [{ name: 'Ríkissaksóknari', address: publicProsecutorEmail }],
        subject: 'Gögn vegna áfrýjunar í máli S-390/2026',
        html: `Héraðsdómur Reykjavíkur hefur sent ný gögn vegna áfrýjunar í máli S-390/2026.<br/><br/>Hægt er að nálgast gögnin á <a href="${mockConfig.clientUrl}/beinir/${caseId}">yfirliti málsins í Réttarvörslugátt</a>.`,
      }),
    )
    expect(then.result).toEqual({ delivered: true })
  })

  it('sends and records nothing when no address is recorded', async () => {
    const mockGetInstitutionContact =
      mockInstitutionContactRepositoryService.getInstitutionContact as jest.Mock
    mockGetInstitutionContact.mockResolvedValue(null)

    const then = await givenWhenThen()

    expect(mockEmailService.sendEmail).not.toHaveBeenCalled()
    expect(mockNotificationRepositoryService.create).not.toHaveBeenCalled()
    expect(then.result).toEqual({ delivered: false })
  })
})
