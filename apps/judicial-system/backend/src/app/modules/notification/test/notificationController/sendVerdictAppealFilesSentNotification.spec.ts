import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingNotificationModule } from '../createTestingNotificationModule'

import { AppealCase, AppealSummons, Case } from '../../../repository'
import { UserInitiatedAppealNotificationType } from '../../dto/appealNotification.dto'
import { SendNotificationResponse } from '../../models/sendNotification.response'

jest.mock('../../../../factories')

interface Then {
  result: SendNotificationResponse
  error: Error
}

type GivenWhenThen = (theCase: Case, appealCase: AppealCase) => Promise<Then>

describe('NotificationController - Send verdict appeal files sent notifications', () => {
  const user = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User
  const caseId = uuid()
  const verdictAppealCase = {
    id: uuid(),
    appealType: AppealCaseType.VERDICT,
    appealSummonses: [
      { id: uuid(), sentToCourtOfAppealsDate: new Date() } as AppealSummons,
    ],
  } as AppealCase
  const rulingAppealCase = {
    id: uuid(),
    appealType: AppealCaseType.RULING,
  } as AppealCase

  let mockQueuedMessages: Message[]
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { queuedMessagesAfterCommit, notificationController } =
      await createTestingNotificationModule()

    mockQueuedMessages = queuedMessagesAfterCommit

    givenWhenThen = async (theCase, appealCase) => {
      const then = {} as Then

      try {
        then.result = await notificationController.sendAppealNotification(
          caseId,
          user,
          theCase,
          appealCase,
          {
            type: UserInitiatedAppealNotificationType.VERDICT_APPEAL_FILES_SENT,
          },
        )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('sent for the verdict appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        {
          id: caseId,
          appealCase: rulingAppealCase,
          verdictAppealCase,
        } as Case,
        verdictAppealCase,
      )
    })

    it('should queue the notification', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          user,
          caseId,
          elementId: verdictAppealCase.id,
          body: { type: AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT },
        },
      ])
      expect(then.result).toEqual({ notificationSent: true })
    })
  })

  // The route resolves any appeal of the case.
  describe.each([
    [
      'a ruling appeal of a case with a verdict appeal',
      { id: caseId, appealCase: rulingAppealCase, verdictAppealCase },
    ],
    [
      'a ruling appeal of a case without a verdict appeal',
      { id: caseId, appealCase: rulingAppealCase },
    ],
  ])('sent for %s', (_, theCase) => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase as Case, rulingAppealCase)
    })

    it('should refuse the notification', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Appeal case ${rulingAppealCase.id} is not the verdict appeal of case ${caseId}`,
      )
      expect(mockQueuedMessages).toEqual([])
    })
  })

  describe.each([
    ['is withdrawn', { appealState: AppealCaseState.WITHDRAWN }],
    ['is completed', { appealState: AppealCaseState.COMPLETED }],
    ['has no appeal summons', { appealSummonses: [] }],
    [
      'has an appeal summons that has not been sent',
      { appealSummonses: [{ id: uuid() } as AppealSummons] },
    ],
  ])('sent for a verdict appeal that %s', (_, appealFields) => {
    const refusedVerdictAppealCase = {
      ...verdictAppealCase,
      ...appealFields,
    } as AppealCase
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        { id: caseId, verdictAppealCase: refusedVerdictAppealCase } as Case,
        refusedVerdictAppealCase,
      )
    })

    it('should refuse the notification', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Verdict appeal ${verdictAppealCase.id} of case ${caseId} does not take files`,
      )
      expect(mockQueuedMessages).toEqual([])
    })
  })
})
