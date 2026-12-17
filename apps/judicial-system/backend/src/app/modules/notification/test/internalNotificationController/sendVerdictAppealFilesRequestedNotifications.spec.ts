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
  NotificationRepositoryService,
} from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'
import { notificationModuleConfig } from '../../notification.config'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (courtId: string) => Promise<Then>

describe('InternalNotificationController - Send verdict appeal files requested notifications', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const courtId = uuid()
  const courtCaseNumber = 'S-390/2026'
  // The domain has to be one the test whitelist lets through, or the
  // recipient list is silently emptied.
  const courtEmail = 'domstoll@omnitrix.is'

  let mockEmailService: EmailService
  let mockNotificationRepositoryService: NotificationRepositoryService
  let mockConfig: ConfigType<typeof notificationModuleConfig>
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    process.env.COURTS_EMAILS = JSON.stringify({ [courtId]: courtEmail })

    const {
      emailService,
      notificationRepositoryService,
      notificationConfig,
      internalNotificationController,
    } = await createTestingNotificationModule()

    mockEmailService = emailService
    mockNotificationRepositoryService = notificationRepositoryService
    mockConfig = notificationConfig

    givenWhenThen = async (onCourtId: string) => {
      const then = {} as Then

      try {
        then.result =
          await internalNotificationController.sendAppealCaseNotification(
            caseId,
            appealCaseId,
            {
              id: caseId,
              courtId: onCourtId,
              courtCaseNumber,
              court: { name: 'Héraðsdómur Reykjavíkur' },
            } as Case,
            { id: appealCaseId } as AppealCase,
            {
              user: { id: uuid() } as User,
              type: AppealCaseNotificationType.VERDICT_APPEAL_FILES_REQUESTED,
            },
          )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  afterEach(() => {
    delete process.env.COURTS_EMAILS
  })

  it('asks the district court of the case for the files', async () => {
    const then = await givenWhenThen(courtId)

    expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(1)
    const [mail] = (mockEmailService.sendEmail as jest.Mock).mock.calls[0]
    expect(mail.to).toEqual([
      { name: 'Héraðsdómur Reykjavíkur', address: courtEmail },
    ])
    expect(mail.subject).toBe('Áfrýjun í máli S-390/2026 - beiðni um gögn')
    expect(mail.html).toBe(
      `Dómi í máli S-390/2026 hefur verið áfrýjað.<br/><br/>Hægt er að senda gögn til ríkissaksóknara á <a href="${mockConfig.clientUrl}/beinir/${caseId}">yfirliti málsins í Réttarvörslugátt</a>.`,
    )
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId,
        type: TrackedNotificationType.VERDICT_APPEAL_FILES_REQUESTED,
      }),
    )
    expect(then.result).toEqual({ delivered: true })
  })

  it('sends and records nothing when the court has no address', async () => {
    const then = await givenWhenThen(uuid())

    expect(mockEmailService.sendEmail).not.toHaveBeenCalled()
    expect(mockNotificationRepositoryService.create).not.toHaveBeenCalled()
    expect(then.result).toEqual({ delivered: false })
  })
})
