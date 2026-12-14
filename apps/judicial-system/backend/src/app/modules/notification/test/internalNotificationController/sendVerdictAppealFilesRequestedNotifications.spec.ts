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

      await internalNotificationController
        .sendAppealCaseNotification(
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
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  afterEach(() => {
    delete process.env.COURTS_EMAILS
  })

  it('asks the district court of the case for the files', async () => {
    const then = await givenWhenThen(courtId)

    expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(1)
    expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: [{ name: 'Héraðsdómur Reykjavíkur', address: courtEmail }],
        subject: 'Áfrýjun í máli S-390/2026 - beiðni um gögn',
        html: `Dómi í máli S-390/2026 hefur verið áfrýjað.<br/><br/>Hægt er að senda gögn til ríkissaksóknara á <a href="${mockConfig.clientUrl}/beinir/${caseId}">yfirliti málsins í Réttarvörslugátt</a>.`,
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
