import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import {
  COURT_OF_APPEAL_VERDICT_APPEAL_OVERVIEW_ROUTE,
  DEFENDER_INDICTMENT_CASE_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  AppealCaseNotificationType,
  AppealCaseType,
  User,
  UserRole,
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

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (options?: {
  appealCaseNumber?: string
  summonsSent?: boolean
  withoutDefence?: boolean
}) => Promise<Then>

describe('InternalNotificationController - Send verdict appeal files sent notifications', () => {
  const {
    coa,
    coaAssistant1,
    coaAssistant2,
    assistant,
    judge1,
    prosecutor,
    appealDefender,
    districtCourtDefender,
    spokesperson,
  } = createTestUsers([
    'coa',
    'coaAssistant1',
    'coaAssistant2',
    'assistant',
    'judge1',
    'prosecutor',
    'appealDefender',
    'districtCourtDefender',
    'spokesperson',
  ])
  const userId = uuid()
  const caseId = uuid()
  const appealCaseId = uuid()
  const courtCaseNumber = 'S-123/2026'
  const clientUrl = 'http://localhost:4200'
  const overviewUrl = `${clientUrl}${COURT_OF_APPEAL_VERDICT_APPEAL_OVERVIEW_ROUTE}/${caseId}?appealCaseId=${appealCaseId}`
  const defenderUrl = `${clientUrl}${DEFENDER_INDICTMENT_CASE_ROUTE}/${caseId}`
  const theCase = {
    id: caseId,
    courtCaseNumber,
    prosecutor: { name: prosecutor.name, email: prosecutor.email },
    defendants: [
      {
        defenderName: districtCourtDefender.name,
        defenderEmail: districtCourtDefender.email,
        isDefenderChoiceConfirmed: true,
        appealDefenderName: appealDefender.name,
        appealDefenderEmail: appealDefender.email,
        appealDefenderNationalId: appealDefender.nationalId,
        isAppealDefenderConfirmed: true,
      },
      {
        appealDefenderName: 'Óstaðfestur verjandi',
        appealDefenderEmail: 'unconfirmed@dummy.dd',
        isAppealDefenderConfirmed: false,
      },
      {
        appealDefenderName: 'Afsalaður verjandi',
        appealDefenderEmail: 'waived@dummy.dd',
        appealDefenderNationalId: '0000000000',
        isAppealDefenderConfirmed: true,
        isAppealDefenderWaived: true,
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
      {
        hasAppealSpokesperson: true,
        isAppealSpokespersonConfirmed: true,
        appealSpokespersonName: 'Talsmaður án kennitölu',
        appealSpokespersonEmail: 'talsmadur@dummy.dd',
      },
      // Shares an address with the assigned judge, who is mailed once.
      {
        hasAppealSpokesperson: true,
        isAppealSpokespersonConfirmed: true,
        appealSpokespersonName: 'Sami póstur',
        appealSpokespersonEmail: judge1.email,
        appealSpokespersonNationalId: '0000000000',
      },
    ],
  } as Case

  let mockEmailService: EmailService
  let mockNotificationRepositoryService: NotificationRepositoryService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    process.env.COURTS_EMAILS = `{"4676f08b-aab4-4b4f-a366-697540788088":"${coa.email}"}`
    process.env.COURT_OF_APPEALS_ASSISTANT_EMAILS = `${coaAssistant1.email}, ${coaAssistant2.email}`

    const {
      emailService,
      notificationRepositoryService,
      internalNotificationController,
    } = await createTestingNotificationModule()

    mockEmailService = emailService
    mockNotificationRepositoryService = notificationRepositoryService

    givenWhenThen = async ({
      appealCaseNumber,
      summonsSent = true,
      withoutDefence = false,
    } = {}) => {
      const then = {} as Then

      const appealCase = {
        id: appealCaseId,
        appealType: AppealCaseType.VERDICT,
        appealCaseNumber,
        sentAppealSummonses: summonsSent ? [{ id: uuid() }] : [],
        appealAssistant: {
          name: assistant.name,
          email: assistant.email,
          role: UserRole.COURT_OF_APPEALS_ASSISTANT,
        },
        appealJudges: [
          {
            displayOrder: 0,
            userId: judge1.id,
            user: {
              name: judge1.name,
              email: judge1.email,
              id: judge1.id,
              role: UserRole.COURT_OF_APPEALS_JUDGE,
            },
          },
        ],
      } as AppealCase

      await internalNotificationController
        .sendAppealCaseNotification(
          caseId,
          appealCaseId,
          {
            ...theCase,
            ...(withoutDefence
              ? { defendants: [], civilClaimants: [] }
              : undefined),
            verdictAppealCase: appealCase,
          } as Case,
          appealCase,
          {
            user: { id: userId } as User,
            type: AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT,
          },
        )
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  describe('the court of appeals has registered its case number', () => {
    const appealCaseNumber = '555/2026'
    const subject = `Gögn vegna áfrýjunar í máli ${courtCaseNumber} (${appealCaseNumber})`
    const details = `Ríkissaksóknari hefur sent ný gögn vegna áfrýjunar í máli ${courtCaseNumber} (Landsréttarmál nr. ${appealCaseNumber}).`
    const htmlWithLink = (url: string) =>
      `${details}<br/><br/>Hægt er að nálgast gögnin á <a href="${url}">yfirliti málsins</a> í Réttarvörslugátt.`
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({ appealCaseNumber })
    })

    it.each([
      ['the court of appeals assistants', 'Landsréttur', coaAssistant1.email],
      ['the court of appeals assistants', 'Landsréttur', coaAssistant2.email],
      ['the court of appeals', 'Landsréttur', coa.email],
      ['the assigned judge', judge1.name, judge1.email],
      ['the appeal assistant', assistant.name, assistant.email],
    ])(
      'emails %s a link to the verdict appeal overview',
      (_, name, address) => {
        expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
          expect.objectContaining({
            to: [{ name, address }],
            subject,
            html: htmlWithLink(overviewUrl),
          }),
        )
      },
    )

    it.each([
      ['the appeal defender', appealDefender.name, appealDefender.email],
      ['the appeal spokesperson', spokesperson.name, spokesperson.email],
    ])('emails %s a link to the defender case page', (_, name, address) => {
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name, address }],
          subject,
          html: htmlWithLink(defenderUrl),
        }),
      )
    })

    // Without a national id there is no signing in, so no link and no tail.
    it('emails an advocate without a national id no link', () => {
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [
            { name: 'Talsmaður án kennitölu', address: 'talsmadur@dummy.dd' },
          ],
          subject,
          html: details,
        }),
      )
    })

    it('emails each address once and leaves out everyone else', () => {
      expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(8)
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name: judge1.name, address: judge1.email }],
        }),
      )
      expect(mockEmailService.sendEmail).not.toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name: 'Sami póstur', address: judge1.email }],
        }),
      )

      for (const address of [
        prosecutor.email,
        districtCourtDefender.email,
        'unconfirmed@dummy.dd',
        'waived@dummy.dd',
      ]) {
        expect(mockEmailService.sendEmail).not.toHaveBeenCalledWith(
          expect.objectContaining({
            to: [expect.objectContaining({ address })],
          }),
        )
      }
    })

    it('records the notification', () => {
      expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith({
        caseId,
        type: AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT,
        recipients: [
          coaAssistant1.email,
          coaAssistant2.email,
          coa.email,
          judge1.email,
          assistant.email,
          appealDefender.email,
          spokesperson.email,
          'talsmadur@dummy.dd',
        ].map((address) => ({ address, success: true })),
      })
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('the court of appeals has not registered its case number', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen()
    })

    it('names the district court case number only', () => {
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name: 'Landsréttur', address: coa.email }],
          subject: `Gögn vegna áfrýjunar í máli ${courtCaseNumber}`,
          html: `Ríkissaksóknari hefur sent ný gögn vegna áfrýjunar í máli ${courtCaseNumber}.<br/><br/>Hægt er að nálgast gögnin á <a href="${overviewUrl}">yfirliti málsins</a> í Réttarvörslugátt.`,
        }),
      )
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name: appealDefender.name, address: appealDefender.email }],
          subject: `Gögn vegna áfrýjunar í máli ${courtCaseNumber}`,
          html: `Ríkissaksóknari hefur sent ný gögn vegna áfrýjunar í máli ${courtCaseNumber}.<br/><br/>Hægt er að nálgast gögnin á <a href="${defenderUrl}">yfirliti málsins</a> í Réttarvörslugátt.`,
        }),
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  // Until a summons has been sent there, the court of appeals cannot open the
  // appeal the mail would point it at.
  describe('no appeal summons has been sent to the court of appeals', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({
        appealCaseNumber: '555/2026',
        summonsSent: false,
      })
    })

    it('emails the defence only', () => {
      expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(4)

      for (const address of [
        coaAssistant1.email,
        coaAssistant2.email,
        coa.email,
        assistant.email,
      ]) {
        expect(mockEmailService.sendEmail).not.toHaveBeenCalledWith(
          expect.objectContaining({
            to: [expect.objectContaining({ address })],
          }),
        )
      }

      // The judge's address belongs to an advocate too, who is still mailed.
      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: [{ name: 'Sami póstur', address: judge1.email }],
          html: expect.stringContaining(defenderUrl),
        }),
      )
      expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith({
        caseId,
        type: AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT,
        recipients: [
          appealDefender.email,
          spokesperson.email,
          'talsmadur@dummy.dd',
          judge1.email,
        ].map((address) => ({ address, success: true })),
      })
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('no appeal summons has been sent and the appeal has no defence', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({ summonsSent: false, withoutDefence: true })
    })

    it('emails nobody', () => {
      expect(mockEmailService.sendEmail).not.toHaveBeenCalled()
      expect(mockNotificationRepositoryService.create).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: false })
    })
  })
})
