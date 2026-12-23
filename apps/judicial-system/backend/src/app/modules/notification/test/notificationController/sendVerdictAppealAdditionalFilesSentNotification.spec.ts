import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingNotificationModule } from '../createTestingNotificationModule'

import { AppealCase, Case } from '../../../repository'
import { UserInitiatedAppealNotificationType } from '../../dto/appealNotification.dto'
import { SendNotificationResponse } from '../../models/sendNotification.response'

jest.mock('../../../../factories')

interface Then {
  result: SendNotificationResponse
  error: Error
}

describe('NotificationController - Send verdict appeal additional files sent notifications', () => {
  const caseId = uuid()
  const appealProsecutor = { id: uuid(), role: UserRole.PROSECUTOR } as User
  const advocate = {
    id: uuid(),
    role: UserRole.DEFENDER,
    nationalId: '1111111111',
  } as User
  const verdictAppealCase = {
    id: uuid(),
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    appealCaseNumber: '555/2026',
  } as AppealCase
  const rulingAppealCase = {
    id: uuid(),
    appealType: AppealCaseType.RULING,
  } as AppealCase
  const caseWith = (overrides: Partial<Case> = {}) =>
    ({
      id: caseId,
      appealProsecutorId: appealProsecutor.id,
      verdictAppealCase,
      defendants: [
        {
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: advocate.nationalId,
        },
      ],
      ...overrides,
    } as Case)

  let mockQueuedMessages: Message[]
  let send: (
    user: User,
    theCase: Case,
    appealCase?: AppealCase,
  ) => Promise<Then>

  beforeEach(async () => {
    const { queuedMessagesAfterCommit, notificationController } =
      await createTestingNotificationModule()

    mockQueuedMessages = queuedMessagesAfterCommit

    send = async (user, theCase, appealCase = verdictAppealCase) => {
      const then = {} as Then

      try {
        then.result = await notificationController.sendAppealNotification(
          caseId,
          user,
          theCase,
          appealCase,
          {
            type: UserInitiatedAppealNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
          },
        )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  it.each([
    ['the appeal prosecutor', appealProsecutor],
    ['a confirmed appeal advocate', advocate],
  ])('should queue the notification for %s', async (_, user) => {
    const then = await send(user, caseWith())

    expect(mockQueuedMessages).toEqual([
      {
        type: MessageType.APPEAL_CASE_NOTIFICATION,
        user,
        caseId,
        elementId: verdictAppealCase.id,
        body: {
          type: AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
        },
      },
    ])
    expect(then.result).toEqual({ notificationSent: true })
  })

  // The route resolves any appeal of the case.
  it('should refuse the notification for a ruling appeal', async () => {
    const then = await send(
      appealProsecutor,
      caseWith({ appealCase: rulingAppealCase }),
      rulingAppealCase,
    )

    expect(then.error).toBeInstanceOf(BadRequestException)
    expect(mockQueuedMessages).toEqual([])
  })

  // Who adds files, and when, is proven where the upload is. Here it is
  // enough that someone who adds none announces none.
  it.each([
    [
      'a prosecutor who is not the appeal prosecutor',
      { id: uuid(), role: UserRole.PROSECUTOR } as User,
      caseWith(),
    ],
    [
      'a defender the court of appeals has not confirmed',
      { ...advocate, nationalId: '2222222222' } as User,
      caseWith(),
    ],
    [
      'an advocate of a completed appeal',
      advocate,
      caseWith({
        verdictAppealCase: {
          ...verdictAppealCase,
          appealState: AppealCaseState.COMPLETED,
        } as AppealCase,
      }),
    ],
  ])('should refuse the notification from %s', async (_, user, theCase) => {
    const then = await send(user, theCase, theCase.verdictAppealCase)

    expect(then.error).toBeInstanceOf(BadRequestException)
    expect(mockQueuedMessages).toEqual([])
  })
})
