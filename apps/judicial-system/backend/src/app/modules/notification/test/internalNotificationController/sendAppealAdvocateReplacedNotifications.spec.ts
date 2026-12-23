import { v4 as uuid } from 'uuid'

import { EmailService } from '@judicial/email-service'

import { DEFENDER_INDICTMENT_CASE_ROUTE } from '@judicial/judicial-system/consts'
import {
  AppealEventType,
  CaseType,
  CivilClaimantNotificationType,
  DefendantNotificationType,
  TrackedNotificationType,
} from '@judicial/judicial-system/types'

import { createTestingNotificationModule } from '../createTestingNotificationModule'

import {
  AppealEventLog,
  Case,
  CivilClaimant,
  Defendant,
  NotificationRepositoryService,
} from '../../../repository'

jest.mock('../../../../factories')

/**
 * The mail the court of appeals sends an advocate once it has confirmed
 * another in their place. The row no longer names them by then, so they are
 * read off the confirmation before the latest.
 */
describe('InternalNotificationController - Send appeal advocate replaced notifications', () => {
  const caseId = uuid()
  const defendantId = uuid()
  const civilClaimantId = uuid()
  // The confirmation the message was queued for: the last one given.
  const confirmationId = uuid()

  const former = {
    advocateName: 'Fyrri Verjandi',
    advocateNationalId: '1111111119',
    advocateEmail: 'fyrri@omnitrix.is',
  }
  const successor = {
    advocateName: 'Nýr Verjandi',
    advocateNationalId: '2222222229',
    advocateEmail: 'nyr@omnitrix.is',
  }

  let mockEmailService: EmailService
  let mockNotificationRepositoryService: NotificationRepositoryService
  let sendForDefendant: (
    advocates: Partial<AppealEventLog>[],
    parties?: Pick<Case, 'defendants' | 'civilClaimants'>,
  ) => Promise<unknown>
  let sendForCivilClaimant: (
    advocates: Partial<AppealEventLog>[],
  ) => Promise<unknown>

  beforeEach(async () => {
    const {
      emailService,
      notificationRepositoryService,
      internalNotificationController,
    } = await createTestingNotificationModule()

    mockEmailService = emailService
    mockNotificationRepositoryService = notificationRepositoryService

    const buildCase = (
      party: { defendantId?: string; civilClaimantId?: string },
      advocates: Partial<AppealEventLog>[],
      parties: Pick<Case, 'defendants' | 'civilClaimants'> = {},
    ) =>
      ({
        id: caseId,
        type: CaseType.INDICTMENT,
        courtCaseNumber: 'S-4275/2025',
        defendants: [{ id: defendantId }, ...(parties.defendants ?? [])],
        civilClaimants: [
          { id: civilClaimantId },
          ...(parties.civilClaimants ?? []),
        ],
        verdictAppealCase: {
          appealCaseNumber: '555/2026',
          appealEventLogs: advocates.map((advocate, index) => ({
            id: index === advocates.length - 1 ? confirmationId : uuid(),
            eventType: AppealEventType.ADVOCATE_CONFIRMED,
            created: new Date(2026, 0, 1, 12, index),
            ...party,
            ...advocate,
          })),
        },
      } as Case)

    sendForDefendant = (advocates, parties) => {
      const theCase = buildCase({ defendantId }, advocates, parties)

      return internalNotificationController.sendDefendantNotification(
        caseId,
        defendantId,
        theCase,
        (theCase.defendants ?? [])[0],
        {
          type: DefendantNotificationType.APPEAL_ADVOCATE_REPLACED,
          appealEventLogId: confirmationId,
        },
      )
    }

    sendForCivilClaimant = (advocates) => {
      const theCase = buildCase({ civilClaimantId }, advocates)

      return internalNotificationController.sendCivilClaimantNotification(
        caseId,
        civilClaimantId,
        theCase,
        (theCase.civilClaimants ?? [])[0] as CivilClaimant,
        {
          type: CivilClaimantNotificationType.APPEAL_ADVOCATE_REPLACED,
          appealEventLogId: confirmationId,
        },
      )
    }
  })

  it('tells the former defender the appointment has lapsed', async () => {
    await sendForDefendant([former, successor])

    expect(mockEmailService.sendEmail).toHaveBeenCalledTimes(1)
    expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Niðurfelling skipunar í máli 555/2026',
        // No longer able to open the case, so nothing points them at it.
        html: 'Landsréttur hefur fellt úr gildi skipun í máli 555/2026.',
        to: [{ name: 'Fyrri Verjandi', address: 'fyrri@omnitrix.is' }],
      }),
    )
    expect(mockNotificationRepositoryService.create).toHaveBeenCalledWith({
      caseId,
      type: TrackedNotificationType.APPEAL_ADVOCATE_REPLACED,
      recipients: [{ address: 'fyrri@omnitrix.is', success: true }],
    })
  })

  // The district court's part of the case stays theirs to read, and so does
  // the appeal while they still act on it for another party. Each row is one
  // other party the former defender is still confirmed for.
  it.each<[string, Pick<Case, 'defendants' | 'civilClaimants'>]>([
    [
      'defended at the district court',
      {
        defendants: [
          {
            isDefenderChoiceConfirmed: true,
            defenderNationalId: former.advocateNationalId,
          } as Defendant,
        ],
      },
    ],
    [
      'spoke for a claimant at the district court',
      {
        civilClaimants: [
          {
            hasSpokesperson: true,
            isSpokespersonConfirmed: true,
            spokespersonNationalId: former.advocateNationalId,
          } as CivilClaimant,
        ],
      },
    ],
    [
      'still defends another defendant on the appeal',
      {
        defendants: [
          {
            isAppealDefenderConfirmed: true,
            appealDefenderNationalId: former.advocateNationalId,
          } as Defendant,
        ],
      },
    ],
    [
      'still acts for a claimant on the appeal',
      {
        civilClaimants: [
          {
            isAppealSpokespersonConfirmed: true,
            appealSpokespersonNationalId: former.advocateNationalId,
          } as CivilClaimant,
        ],
      },
    ],
  ])(
    'links to the case for a former defender who %s',
    async (_, parties) => {
      await sendForDefendant([former, successor], parties)

      expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          html: expect.stringMatching(
            new RegExp(
              `Yfirlit málsins má nálgast á <a href="[^"]*${DEFENDER_INDICTMENT_CASE_ROUTE}/${caseId}">Réttarvörslugátt</a>\\.$`,
            ),
          ),
        }),
      )
    },
  )

  it('writes to nobody when the same defender was confirmed again', async () => {
    await sendForDefendant([former, former])

    expect(mockEmailService.sendEmail).not.toHaveBeenCalled()
    expect(mockNotificationRepositoryService.create).not.toHaveBeenCalled()
  })

  it("tells a civil claimant's former advocate the same way", async () => {
    await sendForCivilClaimant([former, successor])

    expect(mockEmailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Niðurfelling skipunar í máli 555/2026',
        to: [{ name: 'Fyrri Verjandi', address: 'fyrri@omnitrix.is' }],
      }),
    )
  })
})
