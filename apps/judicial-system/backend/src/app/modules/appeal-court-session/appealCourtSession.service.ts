import { Transaction } from 'sequelize'

import { BadRequestException, Inject, Injectable } from '@nestjs/common'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseType,
  type User,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../middleware/queueMessagesAfterCommit'
import {
  AppealCase,
  AppealCourtSession,
  AppealCourtSessionRepositoryService,
  Case,
} from '../repository'
import { CreateAppealCourtSessionDto } from './dto/createAppealCourtSession.dto'
import { UpdateAppealCourtSessionDto } from './dto/updateAppealCourtSession.dto'

// A session read from the Court of Appeals' published agenda follows the
// agenda: the next read would undo a change made here and mail the parties
// about it a second time. It is changed where it was booked.
const assertNotBookedOnAgenda = (session: AppealCourtSession) => {
  if (session.bookingId) {
    throw new BadRequestException(
      `Appeal court session ${session.id} follows the court's published agenda and cannot be changed here`,
    )
  }
}

@Injectable()
export class AppealCourtSessionService {
  constructor(
    private readonly appealCourtSessionRepositoryService: AppealCourtSessionRepositoryService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  // Books a session in a verdict appeal and tells the parties once the
  // booking has committed.
  async create(
    theCase: Case,
    appealCase: AppealCase,
    dto: CreateAppealCourtSessionDto,
    user: User,
    transaction: Transaction,
  ): Promise<AppealCourtSession> {
    // A ruling appeal is decided on the papers, so the route exists only for
    // the verdict appeal. The guard has already matched the appeal to the
    // case; this is the one thing it does not check.
    if (appealCase.appealType !== AppealCaseType.VERDICT) {
      throw new BadRequestException(
        `Appeal case ${appealCase.id} of case ${theCase.id} is not a verdict appeal`,
      )
    }

    this.logger.debug(
      `Creating an appeal court session for case ${theCase.id} and appeal case ${appealCase.id}`,
    )

    const session = await this.appealCourtSessionRepositoryService.create(
      {
        caseId: theCase.id,
        appealCaseId: appealCase.id,
        sessionType: dto.sessionType,
        sessionDate: dto.sessionDate,
        courtRoom: dto.courtRoom,
      },
      { transaction },
    )

    queueMessagesAfterCommit({
      type: MessageType.APPEAL_CASE_NOTIFICATION,
      user,
      caseId: theCase.id,
      elementId: appealCase.id,
      body: {
        type: AppealCaseNotificationType.APPEAL_COURT_SESSION_BOOKED,
        appealCourtSessionId: session.id,
      },
    })

    return session
  }

  // Changes a booked session and tells the parties once the change has
  // committed. No verdict-appeal check here or on delete: the session the
  // guard resolved hangs off the appeal, and only a verdict appeal can
  // have one.
  async update(
    theCase: Case,
    appealCase: AppealCase,
    session: AppealCourtSession,
    dto: UpdateAppealCourtSessionDto,
    user: User,
    transaction: Transaction,
  ): Promise<AppealCourtSession> {
    assertNotBookedOnAgenda(session)

    const update = {
      ...(dto.sessionType !== undefined && { sessionType: dto.sessionType }),
      ...(dto.sessionDate !== undefined && { sessionDate: dto.sessionDate }),
      ...(dto.courtRoom !== undefined && { courtRoom: dto.courtRoom }),
    }

    if (Object.keys(update).length === 0) {
      throw new BadRequestException(
        `Nothing to update in appeal court session ${session.id} of case ${theCase.id}`,
      )
    }

    this.logger.debug(
      `Updating appeal court session ${session.id} of appeal case ${appealCase.id} in case ${theCase.id}`,
    )

    const updated = await this.appealCourtSessionRepositoryService.update(
      session.id,
      appealCase.id,
      update,
      { transaction },
    )

    queueMessagesAfterCommit({
      type: MessageType.APPEAL_CASE_NOTIFICATION,
      user,
      caseId: theCase.id,
      elementId: appealCase.id,
      body: {
        type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CHANGED,
        appealCourtSessionId: session.id,
      },
    })

    return updated
  }

  // Cancels a session and tells the parties once the cancellation has
  // committed. The row is gone by then, so the message carries what the
  // mail says about the session.
  async delete(
    theCase: Case,
    appealCase: AppealCase,
    session: AppealCourtSession,
    user: User,
    transaction: Transaction,
  ): Promise<boolean> {
    assertNotBookedOnAgenda(session)

    this.logger.debug(
      `Deleting appeal court session ${session.id} of appeal case ${appealCase.id} in case ${theCase.id}`,
    )

    const deleted = await this.appealCourtSessionRepositoryService.delete(
      session.id,
      appealCase.id,
      { transaction },
    )

    queueMessagesAfterCommit({
      type: MessageType.APPEAL_CASE_NOTIFICATION,
      user,
      caseId: theCase.id,
      elementId: appealCase.id,
      body: {
        type: AppealCaseNotificationType.APPEAL_COURT_SESSION_CANCELLED,
        appealCourtSession: {
          sessionType: session.sessionType,
          sessionDate: session.sessionDate,
          courtRoom: session.courtRoom,
        },
      },
    })

    return deleted
  }
}
