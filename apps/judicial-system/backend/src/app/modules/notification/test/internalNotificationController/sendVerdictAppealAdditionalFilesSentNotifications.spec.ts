import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { ROUTE_HANDLER_ROUTE } from '@judicial/judicial-system/consts'
import {
  AppealCaseNotificationType,
  AppealCaseType,
  User,
} from '@judicial/judicial-system/types'

import {
  createTestingNotificationModule,
  createTestUsers,
} from '../createTestingNotificationModule'

import {
  AppealCase,
  Case,
  NotificationRepositoryService,
} from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

/**
 * The court of appeals and defence recipients, their links and the mailing
 * of each address once are shared with the files the public prosecution
 * office sends, and proven in sendVerdictAppealFilesSentNotifications.spec.
 * What is this notification's own is the wording, the appeal prosecutor as
 * a recipient, and leaving out whoever added the files.
 */
describe('InternalNotificationController - Send verdict appeal additional files sent notifications', () => {
  const {
    coaAssistant1,
    prosecutor,
    appealDefender,
    otherAppealDefender,
    spokesperson,
  } = createTestUsers([
    'coaAssistant1',
    'prosecutor',
    'appealDefender',
    'otherAppealDefender',
    'spokesperson',
  ])
  // The test users share one national id, and the advocates are told apart
  // by theirs.
  appealDefender.nationalId = '0101010101'
  otherAppealDefender.nationalId = '0202020202'
  spokesperson.nationalId = '0303030303'
  const caseId = uuid()
  const appealCaseId = uuid()
  const courtCaseNumber = 'S-123/2026'
  const appealCaseNumber = '555/2026'
  const appealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
    sentAppealSummonses: [{ id: uuid() }],
  } as AppealCase
  const theCase = {
    id: caseId,
    courtCaseNumber,
    appealProsecutorId: prosecutor.id,
    appealProsecutor: { name: prosecutor.name, email: prosecutor.email },
    defendants: [
      {
        appealDefenderName: appealDefender.name,
        appealDefenderEmail: appealDefender.email,
        appealDefenderNationalId: appealDefender.nationalId,
        isAppealDefenderConfirmed: true,
      },
    ],
    civilClaimants: [
      {
        hasAppealSpokesperson: true,
        isAppealSpokespersonConfirmed: true,
        appealSpokespersonName: spokesperson.name,
        appealSpokespersonEmail: spokesperson.email,
        appealSpokespersonNationalId: spokesperson.nationalId,
      },
    ],
    verdictAppealCase: appealCase,
  } as Case

  let mockEmailService: EmailService
  let mockNotificationRepositoryService: NotificationRepositoryService
  let send: (user: User) => Promise<DeliverResponse>

  beforeEach(async () => {
    process.env.COURTS_EMAILS = '{}'
    process.env.COURT_OF_APPEALS_ASSISTANT_EMAILS = coaAssistant1.email

    const {
      emailService,
      notificationRepositoryService,
      internalNotificationController,
    } = await createTestingNotificationModule()

    mockEmailService = emailService
    mockNotificationRepositoryService = notificationRepositoryService

    send = (user) =>
      internalNotificationController.sendAppealCaseNotification(
        caseId,
        appealCaseId,
        theCase,
        appealCase,
        {
          user,
          type: AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
        },
      )
  })

  it('tells everyone on the appeal but the advocate who added the files', async () => {
    const result = await send({
      id: uuid(),
      nationalId: appealDefender.nationalId,
      email: appealDefender.email,
    } as User)

    expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: [{ name: prosecutor.name, address: prosecutor.email }],
        subject: `Gögn vegna áfrýjunar í máli ${courtCaseNumber} (${appealCaseNumber})`,
        html: `Ný gögn hafa borist vegna áfrýjunar í máli ${courtCaseNumber} (Landsréttarmál nr. ${appealCaseNumber}).<br/><br/>Hægt er að nálgast gögnin á <a href="http://localhost:4200${ROUTE_HANDLER_ROUTE}/${caseId}">yfirliti málsins í Réttarvörslugátt</a>.`,
      }),
    )
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith({
      caseId,
      type: AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
      recipients: [
        coaAssistant1.email,
        spokesperson.email,
        prosecutor.email,
      ].map((address) => ({ address, success: true })),
    })
    expect(result).toEqual({ delivered: true })
  })

  it('leaves the appeal prosecutor out of the mails about their own files', async () => {
    await send({ id: prosecutor.id, email: prosecutor.email } as User)

    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        recipients: [
          coaAssistant1.email,
          appealDefender.email,
          spokesperson.email,
        ].map((address) => ({ address, success: true })),
      }),
    )
  })

  it('leaves the advocate out though they signed in with another address', async () => {
    await send({
      id: uuid(),
      nationalId: appealDefender.nationalId,
      email: 'another@address.is',
    } as User)

    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        recipients: [
          coaAssistant1.email,
          spokesperson.email,
          prosecutor.email,
        ].map((address) => ({ address, success: true })),
      }),
    )
  })

  it('still tells an advocate who shares the address of the one who added the files', async () => {
    const sharedAddressCase = {
      ...theCase,
      defendants: [
        ...(theCase.defendants ?? []),
        {
          appealDefenderName: otherAppealDefender.name,
          appealDefenderEmail: appealDefender.email,
          appealDefenderNationalId: otherAppealDefender.nationalId,
          isAppealDefenderConfirmed: true,
        },
      ],
    } as Case
    const { notificationRepositoryService, internalNotificationController } =
      await createTestingNotificationModule()

    await internalNotificationController.sendAppealCaseNotification(
      caseId,
      appealCaseId,
      sharedAddressCase,
      appealCase,
      {
        user: {
          id: uuid(),
          nationalId: appealDefender.nationalId,
          email: appealDefender.email,
        } as User,
        type: AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
      },
    )

    expect(notificationRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        recipients: [
          coaAssistant1.email,
          appealDefender.email,
          spokesperson.email,
          prosecutor.email,
        ].map((address) => ({ address, success: true })),
      }),
    )
  })
})
