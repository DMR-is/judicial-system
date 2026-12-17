import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'
import { ConfigType } from '@judicial/nest/config'

import {
  AppealCaseNotificationType,
  TrackedNotificationType,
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

      try {
        then.result =
          await internalNotificationController.sendAppealCaseNotification(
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
      } catch (error) {
        then.error = error as Error
      }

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
    const [mail] = (mockEmailService.sendEmail as jest.Mock).mock.calls[0]
    expect(mail.to).toEqual([
      { name: 'Ríkissaksóknari', address: publicProsecutorEmail },
    ])
    expect(mail.subject).toEqual(expect.stringContaining('S-390/2026'))
    expect(mail.html).toEqual(expect.stringContaining('S-390/2026'))
    expect(mail.html).toEqual(
      expect.stringContaining('Héraðsdómur Reykjavíkur'),
    )
    expect(mail.html).toEqual(
      expect.stringContaining(`${mockConfig.clientUrl}/beinir/${caseId}`),
    )
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId,
        type: TrackedNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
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
