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

type GivenWhenThen = (appealCaseNumber?: string) => Promise<Then>

describe('InternalNotificationController - Send verdict appeal withdrawal requested notifications', () => {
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

    givenWhenThen = async (appealCaseNumber) => {
      const then = {} as Then

      try {
        then.result =
          await internalNotificationController.sendAppealCaseNotification(
            caseId,
            appealCaseId,
            {
              id: caseId,
              courtCaseNumber: 'S-123/2026',
              court: { name: 'Héraðsdómur Reykjavíkur' },
              defendants: [{ id: uuid(), name: 'Jón Sigurður Jónsson' }],
            } as Case,
            { id: appealCaseId, appealCaseNumber } as AppealCase,
            {
              user: { id: uuid() } as User,
              type: AppealCaseNotificationType.VERDICT_APPEAL_WITHDRAWAL_REQUESTED,
            },
          )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  const givenContact = () => {
    const mockGetInstitutionContact =
      mockInstitutionContactRepositoryService.getInstitutionContact as jest.Mock
    mockGetInstitutionContact.mockImplementation(
      async (institutionId: string, type: AppealCaseNotificationType) =>
        institutionId === mockConfig.publicProsecutorId &&
        type === AppealCaseNotificationType.VERDICT_APPEAL_WITHDRAWAL_REQUESTED
          ? publicProsecutorEmail
          : null,
    )
  }

  it('tells ríkissaksóknari at the address recorded for the notification', async () => {
    givenContact()

    const then = await givenWhenThen('555/2026')

    expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(1)
    const [mail] = (mockEmailService.sendEmail as jest.Mock).mock.calls[0]
    expect(mail.to).toEqual([
      { name: 'Ríkissaksóknari', address: publicProsecutorEmail },
    ])
    expect(mail.subject).toBe(
      'Beiðni um afturköllun áfrýjunar í máli S-123/2026 (555/2026)',
    )
    expect(mail.html).toBe(
      `Verjandi hefur sent beiðni um afturköllun áfrýjunar í máli S-123/2026 (Landsréttarmál nr. 555/2026).<br/><br/>Hægt er að nálgast beiðnina á <a href="${mockConfig.clientUrl}/beinir/${caseId}">yfirliti málsins í Réttarvörslugátt</a>.`,
    )
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId,
        type: TrackedNotificationType.VERDICT_APPEAL_WITHDRAWAL_REQUESTED,
      }),
    )
    expect(then.result).toEqual({ delivered: true })
  })

  // The court of appeals has a number for the appeal only once it has
  // registered it.
  it('leaves the court of appeals number out until there is one', async () => {
    givenContact()

    await givenWhenThen()

    const [mail] = (mockEmailService.sendEmail as jest.Mock).mock.calls[0]
    expect(mail.subject).toBe(
      'Beiðni um afturköllun áfrýjunar í máli S-123/2026',
    )
    expect(mail.html).toContain(
      'Verjandi hefur sent beiðni um afturköllun áfrýjunar í máli S-123/2026.<br/>',
    )
  })

  // Mail is no place for the name of a defendant.
  it('does not name the defendant', async () => {
    givenContact()

    await givenWhenThen('555/2026')

    const [mail] = (mockEmailService.sendEmail as jest.Mock).mock.calls[0]
    expect(mail.subject).not.toContain('Jón')
    expect(mail.html).not.toContain('Jón')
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
