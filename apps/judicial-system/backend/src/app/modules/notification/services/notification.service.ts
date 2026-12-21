import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  canSendVerdictAppealCaseFiles,
  CaseFileCategory,
  CaseState,
  type User,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../../middleware'
import { type Case } from '../../repository'
import { UserInitiatedAppealNotificationType } from '../dto/appealNotification.dto'
import { UserInitiatedNotificationType } from '../dto/notification.dto'
import { SendNotificationResponse } from '../models/sendNotification.response'

@Injectable()
export class NotificationService {
  private addMessageForNotificationToQueue(
    type: UserInitiatedNotificationType,
    user: User,
    theCase: Case,
  ): void {
    queueMessagesAfterCommit({
      type: MessageType.NOTIFICATION,
      user,
      caseId: theCase.id,
      body: { type },
    })
  }

  // The appeal case is resolved and validated against the case by
  // AppealCaseExistsGuard before this is called.
  async addMessagesForAppealNotificationToQueue(
    type: UserInitiatedAppealNotificationType,
    theCase: Case,
    user: User,
    appealCaseId: string,
  ): Promise<SendNotificationResponse> {
    switch (type) {
      case UserInitiatedAppealNotificationType.APPEAL_CASE_FILES_UPDATED:
        queueMessagesAfterCommit({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          user,
          caseId: theCase.id,
          elementId: appealCaseId,
          body: { type },
        })
        break
      case UserInitiatedAppealNotificationType.VERDICT_APPEAL_FILES_SENT:
        // The route resolves any appeal of the case, and only a verdict appeal
        // has files the public prosecution office sends.
        if (appealCaseId !== theCase.verdictAppealCase?.id) {
          throw new BadRequestException(
            `Appeal case ${appealCaseId} is not the verdict appeal of case ${theCase.id}`,
          )
        }

        // The same rule the upload follows: an appeal that is withdrawn or
        // completed, or has no summons sent to the court of appeals, takes no
        // files, so there is nothing to announce.
        if (!canSendVerdictAppealCaseFiles(user, theCase.verdictAppealCase)) {
          throw new BadRequestException(
            `Verdict appeal ${appealCaseId} of case ${theCase.id} does not take files`,
          )
        }

        queueMessagesAfterCommit({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          user,
          caseId: theCase.id,
          elementId: appealCaseId,
          body: { type },
        })
        break
      case UserInitiatedAppealNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT:
        // The route resolves any appeal of the case, and only a verdict appeal
        // has files the district court sends.
        if (appealCaseId !== theCase.verdictAppealCase?.id) {
          throw new BadRequestException(
            `Appeal case ${appealCaseId} is not the verdict appeal of case ${theCase.id}`,
          )
        }

        if (
          !canSendDistrictCourtVerdictAppealCaseFiles(
            user,
            theCase.verdictAppealCase,
          ) ||
          !theCase.caseFiles?.some(
            (file) =>
              file.category ===
              CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
          )
        ) {
          throw new BadRequestException(
            `Cannot send district court files for verdict appeal ${appealCaseId} of case ${theCase.id}`,
          )
        }

        queueMessagesAfterCommit({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          user,
          caseId: theCase.id,
          elementId: appealCaseId,
          body: { type },
        })
        break
      default:
        throw new InternalServerErrorException(
          `Invalid appeal notification type ${type}`,
        )
    }

    return { notificationSent: true }
  }

  async addMessagesForNotificationToQueue(
    type: UserInitiatedNotificationType,
    theCase: Case,
    user: User,
  ): Promise<SendNotificationResponse> {
    switch (type) {
      case UserInitiatedNotificationType.READY_FOR_COURT:
        this.addMessageForNotificationToQueue(type, user, theCase)

        if (theCase.state === CaseState.RECEIVED) {
          queueMessagesAfterCommit({
            type: MessageType.DELIVERY_TO_COURT_REQUEST,
            user,
            caseId: theCase.id,
          })
        }
        break
      case UserInitiatedNotificationType.ADVOCATE_ASSIGNED:
      case UserInitiatedNotificationType.HEADS_UP:
      case UserInitiatedNotificationType.CASE_FILES_UPDATED:
        this.addMessageForNotificationToQueue(type, user, theCase)
        break
      default:
        throw new InternalServerErrorException(
          `Invalid notification type ${type}`,
        )
    }

    return { notificationSent: true }
  }
}
