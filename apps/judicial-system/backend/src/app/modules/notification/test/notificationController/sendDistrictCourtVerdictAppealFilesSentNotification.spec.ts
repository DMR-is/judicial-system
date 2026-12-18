import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  CaseFileCategory,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingNotificationModule } from '../createTestingNotificationModule'

import { AppealCase, AppealSummons, Case, CaseFile } from '../../../repository'
import { UserInitiatedAppealNotificationType } from '../../dto/appealNotification.dto'
import { SendNotificationResponse } from '../../models/sendNotification.response'

interface Then {
  result: SendNotificationResponse
  error: Error
}

type GivenWhenThen = (theCase: Case, appealCase: AppealCase) => Promise<Then>

describe('NotificationController - Send district court verdict appeal files sent notifications', () => {
  const user = {
    id: uuid(),
    role: UserRole.DISTRICT_COURT_JUDGE,
    institution: { type: InstitutionType.DISTRICT_COURT },
  } as User
  const caseId = uuid()
  const verdictAppealCase = {
    id: uuid(),
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    sentAppealSummonses: [{ id: uuid() } as AppealSummons],
  } as AppealCase
  const districtCourtFile = {
    id: uuid(),
    category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
  } as CaseFile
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
            type: UserInitiatedAppealNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
          },
        )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  it('queues the notification for the verdict appeal', async () => {
    const then = await givenWhenThen(
      {
        id: caseId,
        appealCase: rulingAppealCase,
        verdictAppealCase,
        caseFiles: [districtCourtFile],
      } as Case,
      verdictAppealCase,
    )

    expect(mockQueuedMessages).toEqual([
      {
        type: MessageType.APPEAL_CASE_NOTIFICATION,
        user,
        caseId,
        elementId: verdictAppealCase.id,
        body: {
          type: AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
        },
      },
    ])
    expect(then.result).toEqual({ notificationSent: true })
  })

  // The route resolves any appeal of the case.
  it.each([
    [
      'a ruling appeal of a case with a verdict appeal',
      { id: caseId, appealCase: rulingAppealCase, verdictAppealCase },
    ],
    [
      'a ruling appeal of a case without a verdict appeal',
      { id: caseId, appealCase: rulingAppealCase },
    ],
  ])('refuses the notification for %s', async (_, theCase) => {
    const then = await givenWhenThen(theCase as Case, rulingAppealCase)

    expect(then.error).toBeInstanceOf(BadRequestException)
    expect(then.error.message).toBe(
      `Appeal case ${rulingAppealCase.id} is not the verdict appeal of case ${caseId}`,
    )
    expect(mockQueuedMessages).toEqual([])
  })

  it.each([
    [
      'a withdrawn verdict appeal',
      {
        verdictAppealCase: {
          ...verdictAppealCase,
          appealState: AppealCaseState.WITHDRAWN,
        },
        caseFiles: [districtCourtFile],
      },
    ],
    [
      'a completed verdict appeal',
      {
        verdictAppealCase: {
          ...verdictAppealCase,
          appealState: AppealCaseState.COMPLETED,
        },
        caseFiles: [districtCourtFile],
      },
    ],
    [
      'a verdict appeal without a sent appeal summons',
      {
        verdictAppealCase: { ...verdictAppealCase, sentAppealSummonses: [] },
        caseFiles: [districtCourtFile],
      },
    ],
    [
      'a case without a district court verdict appeal file',
      {
        verdictAppealCase,
        caseFiles: [
          {
            id: uuid(),
            category: CaseFileCategory.APPEAL_RULING,
          },
        ],
      },
    ],
  ])('refuses the notification for %s', async (_, caseFields) => {
    const then = await givenWhenThen(
      { id: caseId, ...caseFields } as Case,
      verdictAppealCase,
    )

    expect(then.error).toBeInstanceOf(BadRequestException)
    expect(then.error.message).toBe(
      `Cannot send district court files for verdict appeal ${verdictAppealCase.id} of case ${caseId}`,
    )
    expect(mockQueuedMessages).toEqual([])
  })
})
