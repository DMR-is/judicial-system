import { Transaction } from 'sequelize'

import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import { MessageType } from '@judicial/judicial-system/message'
import type { User } from '@judicial/judicial-system/types'
import {
  AppealCaseState,
  AppealCaseType,
  CaseIndictmentRulingDecision,
  DefendantEventType,
  DefendantNotificationType,
  DefenderChoice,
  IndictmentCaseReviewDecision,
  isAppealVerdictInEffect,
  isIndictmentCase,
  isPrisonAdminUser,
  isReviewDecisionLocked,
  isVerdictAppealPastReview,
  RequestCaseNotificationType,
  RequestSharedWithDefender,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../middleware'
import {
  buildAdvocateConfirmedEvent,
  getVerdictAppealDefender,
  hasConfirmedAdvocateToTell,
  hasStandingVerdictAppeal,
  namesADifferentAdvocate,
  presentValue,
  shouldResendVerdictAppealDefendantMail,
  verdictAppealConcernedDefendantIds,
} from '../appeal-case/appealCase.helpers'
import { AppealCaseService } from '../appeal-case/appealCase.service'
import { CourtService } from '../court'
import { LawyerRegistryService } from '../lawyer-registry'
import {
  AppealCase,
  AppealDecisionRepositoryService,
  AppealEventLogRepositoryService,
  AppealStatementDeadlineRepositoryService,
  AppealVerdictRepositoryService,
  Case,
  CaseFileRepositoryService,
  Defendant,
  DefendantEventLog,
  DefendantEventLogRepositoryService,
  DefendantRepositoryService,
  UpdateDefendant,
} from '../repository'
import { CreateDefendantDto } from './dto/createDefendant.dto'
import { InternalUpdateDefendantDto } from './dto/internalUpdateDefendant.dto'
import { UpdateDefendantDto } from './dto/updateDefendant.dto'
import { UpdateDefendantsItemDto } from './dto/updateDefendants.dto'
import { DeliverResponse } from './models/deliver.response'

@Injectable()
export class DefendantService {
  constructor(
    private readonly defendantRepositoryService: DefendantRepositoryService,
    private readonly defendantEventLogRepositoryService: DefendantEventLogRepositoryService,
    private readonly appealDecisionRepositoryService: AppealDecisionRepositoryService,
    private readonly appealEventLogRepositoryService: AppealEventLogRepositoryService,
    private readonly appealStatementDeadlineRepositoryService: AppealStatementDeadlineRepositoryService,
    private readonly appealVerdictRepositoryService: AppealVerdictRepositoryService,
    private readonly caseFileRepositoryService: CaseFileRepositoryService,
    private readonly courtService: CourtService,
    private readonly lawyerRegistryService: LawyerRegistryService,
    @Inject(forwardRef(() => AppealCaseService))
    private readonly appealCaseService: AppealCaseService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  private addMessagesForSendDefendantsNotUpdatedAtCourtNotificationToQueue(
    theCase: Case,
    user: User,
  ): void {
    queueMessagesAfterCommit({
      type: MessageType.NOTIFICATION,
      user,
      caseId: theCase.id,
      body: {
        type: RequestCaseNotificationType.DEFENDANTS_NOT_UPDATED_AT_COURT,
      },
    })
  }

  private hasValidDefendantNationalIdForCourtDelivery(
    defendant: Defendant,
  ): defendant is Defendant & { nationalId: string } {
    const { nationalId } = defendant

    if (defendant.noNationalId || !nationalId) {
      return false
    }

    return (
      nationalId.replace('-', '').length === 10 && !nationalId.endsWith('5') // Temporary national id from the police system
    )
  }

  private addMessagesForDeliverDefendantToCourtToQueue(
    defendant: Defendant,
    user: User,
  ): void {
    queueMessagesAfterCommit({
      type: MessageType.DELIVERY_TO_COURT_REQUEST_DEFENDANT,
      user,
      caseId: defendant.caseId,
      elementId: defendant.id,
    })
  }

  private addMessagesForIndictmentToPrisonAdminChangesToQueue(
    defendant: Defendant,
    caseId: string,
  ): void {
    const messageType =
      defendant.isSentToPrisonAdmin === true
        ? DefendantNotificationType.INDICTMENT_SENT_TO_PRISON_ADMIN
        : DefendantNotificationType.INDICTMENT_WITHDRAWN_FROM_PRISON_ADMIN

    queueMessagesAfterCommit({
      type: MessageType.DEFENDANT_NOTIFICATION,
      caseId,
      elementId: defendant.id,
      body: { type: messageType },
    })
  }

  private addMessagesForRequestCaseUpdateDefendantToQueue(
    theCase: Case,
    updatedDefendant: Defendant,
    oldDefendant: Defendant,
    user: User,
  ): void {
    if (!theCase.courtCaseNumber) {
      return
    }

    // Handling of updates sent to the court system
    // A defendant is updated after the case has been received by the court.
    if (updatedDefendant.noNationalId !== oldDefendant.noNationalId) {
      // A defendant nationalId is added or removed. Attempt to add the
      // defendant to the court case. In case there is no national id, the court
      // will be notified.
      this.addMessagesForDeliverDefendantToCourtToQueue(updatedDefendant, user)
    } else if (updatedDefendant.nationalId !== oldDefendant.nationalId) {
      // A defendant is replaced. Attempt to add the defendant to the court
      // case, but also ask the court to verify defendants.
      this.addMessagesForSendDefendantsNotUpdatedAtCourtNotificationToQueue(
        theCase,
        user,
      )
      this.addMessagesForDeliverDefendantToCourtToQueue(updatedDefendant, user)
    } else if (
      updatedDefendant.defenderEmail !== oldDefendant.defenderEmail ||
      updatedDefendant.defenderName !== oldDefendant.defenderName
    ) {
      // Defender email or name changed — re-deliver defender info to court.
      this.addMessagesForDeliverDefendantToCourtToQueue(updatedDefendant, user)
    }
  }

  private addMessagesForIndictmentCaseUpdateDefendantToQueue(
    theCase: Case,
    updatedDefendant: Defendant,
    oldDefendant: Defendant,
    user: User,
  ): void {
    if (!theCase.courtCaseNumber) {
      return
    }

    if (
      updatedDefendant.isDefenderChoiceConfirmed &&
      !oldDefendant.isDefenderChoiceConfirmed
    ) {
      // Defender choice was just confirmed by the court
      queueMessagesAfterCommit({
        type: MessageType.DELIVERY_TO_COURT_INDICTMENT_DEFENDANT,
        user,
        caseId: theCase.id,
        elementId: updatedDefendant.id,
      })

      if (
        updatedDefendant.defenderChoice === DefenderChoice.CHOOSE ||
        updatedDefendant.defenderChoice === DefenderChoice.DELEGATE
      ) {
        // Defender was just confirmed by judge
        if (!oldDefendant.isDefenderChoiceConfirmed) {
          // send general defender assignment email
          queueMessagesAfterCommit({
            type: MessageType.DEFENDANT_NOTIFICATION,
            caseId: theCase.id,
            body: { type: DefendantNotificationType.DEFENDER_ASSIGNED },
            elementId: updatedDefendant.id,
          })
          // send a notification to follow-up on scheduled court date
          queueMessagesAfterCommit({
            type: MessageType.DEFENDANT_NOTIFICATION,
            caseId: theCase.id,
            user,
            body: {
              type: DefendantNotificationType.DEFENDER_COURT_DATE_FOLLOW_UP,
            },
            elementId: updatedDefendant.id,
          })
        }
      }
    } else if (
      updatedDefendant.isSentToPrisonAdmin !== undefined &&
      updatedDefendant.isSentToPrisonAdmin !== oldDefendant.isSentToPrisonAdmin
    ) {
      this.addMessagesForIndictmentToPrisonAdminChangesToQueue(
        updatedDefendant,
        theCase.id,
      )
    }
  }

  // The court of appeals robot was told who this defendant is and who defends
  // them on the verdict appeal when the court registered its case number, so a
  // later change of either has to reach it too - for a defendant the appeal
  // concerns, as those are the ones it was told about. A new appeal defender,
  // or a waiver, reaches it when the court confirms it rather than when it is
  // picked (shouldResendVerdictAppealDefendantMail). The district court's
  // defender is held to the same: one the district court has not confirmed is
  // never sent, so a new choice or another defender made through the digital
  // mailbox, which takes that confirmation back, sends nothing. As with the
  // district court, the appeal being over does not stop the update. A change
  // made on the defendant's own behalf, through the digital mailbox, has no
  // user.
  private addMessagesForVerdictAppealDefendantChangedToQueue(
    theCase: Case,
    updatedDefendant: Defendant,
    oldDefendant: Defendant,
    user?: User,
  ): void {
    const verdictAppealCase = theCase.verdictAppealCase

    if (
      !verdictAppealCase?.appealCaseNumber ||
      !verdictAppealConcernedDefendantIds(verdictAppealCase).includes(
        updatedDefendant.id,
      ) ||
      !shouldResendVerdictAppealDefendantMail(oldDefendant, updatedDefendant)
    ) {
      return
    }

    queueMessagesAfterCommit({
      type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
      user,
      caseId: theCase.id,
      elementId: [verdictAppealCase.id, updatedDefendant.id],
    })
  }

  async createForNewCase(
    caseId: string,
    defendantToCreate: CreateDefendantDto & {
      requestSharedWithDefender?: RequestSharedWithDefender
    },
    transaction: Transaction,
  ): Promise<Defendant> {
    return this.defendantRepositoryService.create(
      { ...defendantToCreate, caseId },
      { transaction },
    )
  }

  async create(
    theCase: Case,
    defendantToCreate: CreateDefendantDto,
    user: User,
    transaction: Transaction,
  ): Promise<Defendant> {
    const defendant = await this.defendantRepositoryService.create(
      {
        ...defendantToCreate,
        caseId: theCase.id,
      },
      { transaction },
    )

    if (theCase.courtCaseNumber) {
      // This should only happen to non-indictment cases.
      // A defendant is added after the case has been received by the court.
      // Attempt to add the new defendant to the court case.
      this.addMessagesForDeliverDefendantToCourtToQueue(defendant, user)
    }

    return defendant
  }

  async updateDatabaseDefendant(
    caseId: string,
    defendantId: string,
    update: UpdateDefendant,
    transaction: Transaction,
  ) {
    return this.defendantRepositoryService.update(caseId, defendantId, update, {
      transaction,
    })
  }

  private async updateRequestCaseDefendant(
    theCase: Case,
    defendant: Defendant,
    update: UpdateDefendantDto,
    user: User,
    transaction: Transaction,
  ): Promise<Defendant> {
    const updatedDefendant = await this.updateDatabaseDefendant(
      theCase.id,
      defendant.id,
      update,
      transaction,
    )

    this.addMessagesForRequestCaseUpdateDefendantToQueue(
      theCase,
      updatedDefendant,
      defendant,
      user,
    )

    return updatedDefendant
  }

  async createDefendantEvent(
    event: {
      caseId: string
      defendantId: string
      eventType: DefendantEventType
      verdictId?: string
      user?: User
    },
    transaction: Transaction,
  ): Promise<void> {
    if (event.user) {
      await this.defendantEventLogRepositoryService.createWithUser(
        event.eventType,
        event.caseId,
        event.defendantId,
        event.user,
        transaction,
        ...(event.verdictId ? [{ verdictId: event.verdictId }] : []),
      )

      return
    }

    await this.defendantEventLogRepositoryService.create(event, {
      transaction,
    })
  }

  private async handleEventLogUpdates(
    theCase: Case,
    defendant: Defendant,
    updatedDefendant: UpdateDefendantDto,
    user: User,
    transaction: Transaction,
    verdictAppealCase = theCase.verdictAppealCase,
  ) {
    if (
      updatedDefendant.indictmentReviewDecision &&
      updatedDefendant.indictmentReviewDecision !==
        defendant.indictmentReviewDecision
    ) {
      await this.createDefendantEvent(
        {
          caseId: theCase.id,
          defendantId: defendant.id,
          eventType: DefendantEventType.INDICTMENT_REVIEWED,
          user,
        },
        transaction,
      )
    }

    // When the decision on the court of appeals verdict was taken, and by
    // whom. A changed decision is a new act of review and is recorded again.
    if (
      updatedDefendant.appealVerdictReviewDecision &&
      updatedDefendant.appealVerdictReviewDecision !==
        defendant.appealVerdictReviewDecision
    ) {
      await this.createDefendantEvent(
        {
          caseId: theCase.id,
          defendantId: defendant.id,
          eventType: DefendantEventType.APPEAL_VERDICT_REVIEWED,
          user,
        },
        transaction,
      )
    }

    // The court of appeals confirming this defendant's defender for the
    // appeal. Written in the same transaction as the confirmation so the two
    // cannot drift: the letter of appointment is signed by whoever confirmed
    // and dated the day they did, and the defendant row keeps neither.
    //
    // No verdict appeal means no proceeding to record it against, which a
    // court of appeals user reaching this defendant through a ruling appeal
    // alone would be. The confirmation still saves.
    if (
      updatedDefendant.isAppealDefenderConfirmed &&
      !defendant.isAppealDefenderConfirmed &&
      verdictAppealCase
    ) {
      const confirmation = buildAdvocateConfirmedEvent({
        theCase,
        appealCase: verdictAppealCase,
        party: { defendantId: defendant.id },
        actor: user,
        // A defendant who wants no counsel is confirmed too, and that
        // confirmation names nobody.
        advocate: updatedDefendant.isAppealDefenderWaived
          ? undefined
          : {
              name: updatedDefendant.appealDefenderName,
              nationalId: updatedDefendant.appealDefenderNationalId,
              email: updatedDefendant.appealDefenderEmail,
            },
      })

      await this.appealEventLogRepositoryService.create(confirmation, {
        transaction,
      })

      // Telling the defender the court of appeals has recorded them. Queued
      // after commit, so a confirmation that rolls back sends nothing.
      queueMessagesAfterCommit({
        type: MessageType.DEFENDANT_NOTIFICATION,
        caseId: theCase.id,
        elementId: defendant.id,
        body: { type: DefendantNotificationType.APPEAL_DEFENDER_ASSIGNED },
      })

      // An earlier confirmation that recorded an address may have named a
      // defender this one replaces. Whether it did is decided when the
      // message is handled, from this confirmation and the one before it.
      if (
        hasConfirmedAdvocateToTell(verdictAppealCase, {
          defendantId: defendant.id,
        })
      ) {
        queueMessagesAfterCommit({
          type: MessageType.DEFENDANT_NOTIFICATION,
          caseId: theCase.id,
          elementId: defendant.id,
          body: {
            type: DefendantNotificationType.APPEAL_ADVOCATE_REPLACED,
            appealEventLogId: confirmation.id,
          },
        })
      }
    }
  }

  /**
   * Files or withdraws the prosecution's verdict appeal for this defendant,
   * from the review decision that is being saved and in the same transaction.
   *
   * For the public prosecution the reviewer's decision *is* the appeal, so the
   * two must not be able to drift apart: deciding to appeal files one, taking
   * the decision back withdraws it, and either the pair lands or neither does.
   *
   * Only ever reached when the API asked for it - it reads the
   * INDICTMENT_APPEAL feature, the backend does not.
   */
  private async handleVerdictAppealUpdates(
    theCase: Case,
    defendant: Defendant,
    update: UpdateDefendantDto,
    user: User,
    transaction: Transaction,
  ): Promise<AppealCase | undefined> {
    const decision = update.indictmentReviewDecision

    // Only a decision that actually changed is an act of review, and only a
    // ruling is appealed this way - a fine is appealed as a ruling order.
    if (
      decision === undefined ||
      decision === defendant.indictmentReviewDecision ||
      theCase.indictmentRulingDecision !== CaseIndictmentRulingDecision.RULING
    ) {
      return
    }

    if (decision === IndictmentCaseReviewDecision.APPEAL) {
      // Handed back rather than dropped: one request may both register the
      // appeal and confirm an advocate on it, and the confirmation has no
      // proceeding to record itself against until this has run.
      return this.appealCaseService.create(
        theCase,
        user,
        undefined,
        transaction,
        {
          defendantId: defendant.id,
        },
      )
    }

    // Changed away from an appeal. A decision recorded as APPEAL before verdict
    // appeals were switched on has no appeal case and no event behind it -
    // there is nothing to withdraw, and asking to withdraw it would be refused.
    if (
      defendant.indictmentReviewDecision !==
        IndictmentCaseReviewDecision.APPEAL ||
      !theCase.verdictAppealCase ||
      !hasStandingVerdictAppeal(
        theCase.verdictAppealCase,
        defendant.id,
        'PROSECUTION',
      )
    ) {
      return
    }

    await this.appealCaseService.withdrawProsecutionVerdictAppeal(
      theCase,
      theCase.verdictAppealCase,
      defendant.id,
      user,
      transaction,
    )
  }

  private async updateIndictmentCaseDefendant(
    theCase: Case,
    defendant: Defendant,
    update: UpdateDefendantDto,
    user: User,
    transaction: Transaction,
    registerVerdictAppeal?: boolean,
  ): Promise<Defendant> {
    // A confirmation names a person, so one cannot survive the person
    // changing. The screen makes the court confirm again; the API has to
    // enforce the same rule, or the letter would print the new defender over
    // the signatory and date of the confirmation that named the old one.
    const effectiveUpdate =
      defendant.isAppealDefenderConfirmed &&
      namesADifferentAdvocate(
        {
          name: defendant.appealDefenderName,
          nationalId: defendant.appealDefenderNationalId,
        },
        {
          name: update.appealDefenderName,
          nationalId: update.appealDefenderNationalId,
        },
      )
        ? { ...update, isAppealDefenderConfirmed: false }
        : update

    // A defendant sent to the prison admin starts there afresh. What the
    // prison admin recorded on an earlier send - the punishment and that the
    // verdict is registered - describes the verdict sent then, and a defendant
    // sent again may be sent on another: the court of appeals verdict in place
    // of the district court verdict. Cleared on the send and not on the
    // withdrawal, so that withdrawing by mistake loses nothing.
    const isBeingSentToPrisonAdmin =
      update.isSentToPrisonAdmin === true && !defendant.isSentToPrisonAdmin

    const updatedDefendant = await this.updateDatabaseDefendant(
      theCase.id,
      defendant.id,
      isBeingSentToPrisonAdmin
        ? {
            ...effectiveUpdate,
            punishmentType: null,
            isRegisteredInPrisonSystem: null,
          }
        : effectiveUpdate,
      transaction,
    )

    // Logged on the send itself, not on every update that says sent: the lists
    // read a send that follows the prison admin's opening as a new send.
    if (isBeingSentToPrisonAdmin) {
      await this.createDefendantEvent(
        {
          caseId: theCase.id,
          defendantId: defendant.id,
          eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
        },
        transaction,
      )
    }

    if (
      update.isClosedWithoutEnforcement &&
      !defendant.isClosedWithoutEnforcement
    ) {
      await this.createDefendantEvent(
        {
          caseId: theCase.id,
          defendantId: defendant.id,
          eventType: DefendantEventType.CLOSED_WITHOUT_ENFORCEMENT,
          user,
        },
        transaction,
      )
    }

    this.addMessagesForIndictmentCaseUpdateDefendantToQueue(
      theCase,
      updatedDefendant,
      defendant,
      user,
    )

    this.addMessagesForVerdictAppealDefendantChangedToQueue(
      theCase,
      updatedDefendant,
      defendant,
      user,
    )

    // Before the event log, not after: a request that registers the appeal and
    // confirms an advocate on it in one go has no proceeding to record the
    // confirmation against until this has run. The two are independent
    // otherwise - this reads the review decision, that writes events.
    const registeredVerdictAppeal = registerVerdictAppeal
      ? await this.handleVerdictAppealUpdates(
          theCase,
          defendant,
          update,
          user,
          transaction,
        )
      : undefined

    await this.handleEventLogUpdates(
      theCase,
      defendant,
      updatedDefendant,
      user,
      transaction,
      registeredVerdictAppeal ?? theCase.verdictAppealCase,
    )

    if (
      update.punishmentType !== undefined &&
      update.punishmentType !== null &&
      isPrisonAdminUser(user)
    ) {
      const eventLogs = defendant.eventLogs ?? []
      if (
        defendant.isSentToPrisonAdmin &&
        !DefendantEventLog.hasValidOpenByPrisonAdminEvent(eventLogs)
      ) {
        await this.createDefendantEvent(
          {
            caseId: theCase.id,
            defendantId: defendant.id,
            eventType: DefendantEventType.OPENED_BY_PRISON_ADMIN,
            user,
          },
          transaction,
        )
      }
    }

    return updatedDefendant
  }

  async update(
    theCase: Case,
    defendant: Defendant,
    updateWithIntent: UpdateDefendantDto,
    user: User,
    transaction: Transaction,
  ): Promise<Defendant> {
    // The intent to file or withdraw the prosecution's verdict appeal rides
    // along with the decision but is not a defendant field, so it never reaches
    // the database update.
    const { registerVerdictAppeal, ...updateFields } = updateWithIntent
    let update: UpdateDefendantDto = updateFields
    // Closing without enforcement is only valid for indictment defendants and
    // is irreversible through this endpoint - reopening a case resets the flag
    // in the case reopen workflow.
    if (update.isClosedWithoutEnforcement !== undefined) {
      if (
        !isIndictmentCase(theCase.type) ||
        update.isClosedWithoutEnforcement !== true
      ) {
        throw new BadRequestException(
          'Closed without enforcement can only be set for indictment case defendants',
        )
      }

      // Enforcement is mutually exclusive with closing without enforcement -
      // a defendant sent to prison admin must be withdrawn first.
      if (defendant.isSentToPrisonAdmin || update.isSentToPrisonAdmin) {
        throw new BadRequestException(
          'Closed without enforcement cannot be set for a defendant sent to prison admin',
        )
      }
    }

    // A court of appeals verdict that has been appealed to the supreme court is
    // not enforced. The office removes its record of the appeal first.
    if (
      update.isSentToPrisonAdmin === true &&
      !defendant.isSentToPrisonAdmin &&
      isAppealVerdictInEffect(theCase.verdictAppealCase, defendant.id) &&
      defendant.appealVerdicts?.some((verdict) => verdict.appealDate)
    ) {
      throw new BadRequestException(
        `Defendant ${defendant.id} cannot be sent to prison admin while the court of appeals verdict is appealed to the supreme court`,
      )
    }

    if (
      update.defenderNationalId === null &&
      !(
        update.defenderEmail === null &&
        update.defenderName === null &&
        update.defenderPhoneNumber === null
      )
    ) {
      const { defenderNationalId: _, ...rest } = update
      update = rest
    }

    // The reviewer's decision on an indictment verdict is the prosecution's
    // appeal or its absence. Once the court of appeals has received the verdict
    // appeal the decision is made; the web creates and withdraws the appeal
    // from the decision, and this keeps the two from drifting apart.
    //
    // Made for the defendants the appeal concerns, that is - see
    // isReviewDecisionLocked, which the web disables the decision with. A
    // co-defendant who neither appealed nor was appealed against is still the
    // reviewer's to decide on, and would otherwise be left undecided for good.
    if (
      update.indictmentReviewDecision !== undefined &&
      update.indictmentReviewDecision !== defendant.indictmentReviewDecision &&
      isVerdictAppealPastReview(theCase.verdictAppealCase)
    ) {
      if (isReviewDecisionLocked(theCase.verdictAppealCase, defendant.id)) {
        throw new BadRequestException(
          'The review decision cannot change once the court of appeals has received the verdict appeal',
        )
      }

      // What is closed for a co-defendant is the decision to appeal: the court
      // of appeals has the case as it stands. Filing that appeal is refused
      // where it is filed, but it is only filed when the API asks for it, and
      // a decision saved as an appeal with none behind it would list the
      // defendant as appealed for as long as the appeal of the others lasts,
      // and nowhere after.
      if (
        update.indictmentReviewDecision === IndictmentCaseReviewDecision.APPEAL
      ) {
        throw new BadRequestException(
          `The prosecution cannot appeal regarding defendant ${defendant.id} once the court of appeals has received the verdict appeal`,
        )
      }
    }

    // The decision on the court of appeals verdict belongs to the prosecutor
    // who argued the appeal - it is not assigned for review the way a district
    // court verdict is - and there is nothing to decide on until the court has
    // released its outcome, which is what completes the appeal. Asked only of
    // a decision that changes, so a client that sends the defendant back as it
    // read it is not refused.
    if (
      update.appealVerdictReviewDecision !== undefined &&
      update.appealVerdictReviewDecision !==
        (defendant.appealVerdictReviewDecision ?? null)
    ) {
      if (theCase.appealProsecutorId !== user.id) {
        throw new ForbiddenException(
          'Only the appeal prosecutor can review the court of appeals verdict',
        )
      }

      if (
        theCase.verdictAppealCase?.appealState !== AppealCaseState.COMPLETED
      ) {
        throw new BadRequestException(
          'The court of appeals verdict cannot be reviewed before the court has completed the verdict appeal',
        )
      }

      // A co-defendant the appeal did not concern has no court of appeals
      // verdict: the district court verdict still counts for them, and that
      // is the one reviewed.
      if (!isAppealVerdictInEffect(theCase.verdictAppealCase, defendant.id)) {
        throw new BadRequestException(
          `The court of appeals verdict does not concern defendant ${defendant.id}`,
        )
      }
    }

    if (isIndictmentCase(theCase.type)) {
      return this.updateIndictmentCaseDefendant(
        theCase,
        defendant,
        update,
        user,
        transaction,
        registerVerdictAppeal,
      )
    } else {
      return this.updateRequestCaseDefendant(
        theCase,
        defendant,
        update,
        user,
        transaction,
      )
    }
  }

  async updateMany(
    theCase: Case,
    updates: UpdateDefendantsItemDto[],
    user: User,
    transaction: Transaction,
    registerVerdictAppeal?: boolean,
  ): Promise<Defendant[]> {
    const defendantIds = updates.map((update) => update.defendantId)

    if (new Set(defendantIds).size !== defendantIds.length) {
      throw new BadRequestException(
        `A defendant of case ${theCase.id} is named more than once`,
      )
    }

    const defendants = defendantIds.map((defendantId) => {
      const defendant = theCase.defendants?.find((d) => d.id === defendantId)

      if (!defendant) {
        throw new NotFoundException(
          `Defendant ${defendantId} of case ${theCase.id} does not exist`,
        )
      }

      return defendant
    })

    const updatedDefendants: Defendant[] = []

    // One at a time: the updates share the request's transaction, which runs
    // one query at a time.
    for (const [index, { defendantId: _, ...update }] of updates.entries()) {
      updatedDefendants.push(
        await this.update(
          theCase,
          defendants[index],
          registerVerdictAppeal ? { ...update, registerVerdictAppeal } : update,
          user,
          transaction,
        ),
      )
    }

    return updatedDefendants
  }

  async updateRestricted(
    theCase: Case,
    defendant: Defendant,
    update: InternalUpdateDefendantDto,
    transaction: Transaction,
  ): Promise<Defendant> {
    // The reason we have a separate dto for this is because requests that end
    // here are initiated by outside API's which should not be able to edit
    // other fields directly Defendant updates originating from the judicial
    // system should use the UpdateDefendantDto and go through the update method
    // above using the defendantId.
    if (
      update.defenderNationalId === null &&
      !(
        update.defenderEmail === null &&
        update.defenderName === null &&
        update.defenderPhoneNumber === null
      )
    ) {
      const { defenderNationalId: _, ...rest } = update
      update = rest
    }

    // If there is a change in the defender choice after the judge has confirmed
    // the choice, we need to set the isDefenderChoiceConfirmed to false
    const resetDefenderChoiceConfirmed =
      defendant?.isDefenderChoiceConfirmed &&
      ((update.defenderChoice &&
        defendant?.defenderChoice !== update.defenderChoice) ||
        (update.defenderNationalId &&
          defendant?.defenderNationalId !== update.defenderNationalId))

    // Citizen CoA wish (requestedAppealDefender*): lock once a wish exists or
    // the court has already confirmed settled appeal counsel. Settled
    // appealDefender* / waive are not on the internal DTO — only the court
    // update path writes those.
    const appealWishUpdateRequested =
      update.requestedAppealDefenderChoice !== undefined ||
      update.requestedAppealDefenderNationalId !== undefined ||
      update.requestedAppealDefenderName !== undefined
    const appealWishLocked =
      Boolean(defendant.isAppealDefenderConfirmed) ||
      Boolean(defendant.requestedAppealDefenderChoice)

    if (appealWishUpdateRequested && appealWishLocked) {
      throw new ForbiddenException(
        'Appeal defender choice can no longer be changed',
      )
    }

    const updatedDefendant = await this.updateDatabaseDefendant(
      theCase.id,
      defendant.id,
      {
        ...update,
        ...(resetDefenderChoiceConfirmed && {
          isDefenderChoiceConfirmed: false,
        }),
      },
      transaction,
    )

    this.addMessagesForVerdictAppealDefendantChangedToQueue(
      theCase,
      updatedDefendant,
      defendant,
    )

    // Only when this request sets DELEGATE — not when appeal-counsel patches
    // touch a defendant who already delegated their district defender.
    if (update.defenderChoice === DefenderChoice.DELEGATE) {
      queueMessagesAfterCommit({
        type: MessageType.DEFENDANT_NOTIFICATION,
        caseId: theCase.id,
        elementId: updatedDefendant.id,
        body: {
          type: DefendantNotificationType.DEFENDANT_DELEGATED_DEFENDER_CHOICE,
        },
      })
    } else if (
      !updatedDefendant.isDefenderChoiceConfirmed &&
      updatedDefendant.defenderChoice === DefenderChoice.CHOOSE &&
      (updatedDefendant.defenderChoice !== defendant.defenderChoice ||
        updatedDefendant.defenderNationalId !== defendant.defenderNationalId)
    ) {
      // Notify the court if the defendant has changed the defender choice
      queueMessagesAfterCommit({
        type: MessageType.DEFENDANT_NOTIFICATION,
        caseId: theCase.id,
        elementId: updatedDefendant.id,
        body: { type: DefendantNotificationType.DEFENDANT_SELECTED_DEFENDER },
      })
    }

    return updatedDefendant
  }

  // A defendant's files go with the defendant, so they are deleted first in
  // the same transaction - the delete of the defendant would otherwise fail on
  // the case file foreign key.
  async delete(
    theCase: Case,
    defendantId: string,
    user: User,
    transaction: Transaction,
  ): Promise<boolean> {
    await this.caseFileRepositoryService.deleteAllForDefendant(
      theCase.id,
      defendantId,
      { transaction },
    )

    // The deadlines and appeal verdicts reference the defendant without a
    // cascade, so they go before the row they point at.
    await this.appealStatementDeadlineRepositoryService.deleteAllForDefendant(
      theCase.id,
      defendantId,
      { transaction },
    )

    await this.appealVerdictRepositoryService.deleteAllForDefendant(
      theCase.id,
      defendantId,
      { transaction },
    )

    // So do the in-court appeal decisions recorded for the defendant - a
    // request case's court record can hold one while the prosecutor may still
    // remove the defendant.
    await this.appealDecisionRepositoryService.deleteAllForDefendant(
      theCase.id,
      defendantId,
      { transaction },
    )

    await this.defendantRepositoryService.delete(theCase.id, defendantId, {
      transaction,
    })

    if (theCase.courtCaseNumber) {
      // This should only happen to non-indictment cases.
      // A defendant is removed after the case has been received by the court.
      // Ask the court to verify defendants.
      this.addMessagesForSendDefendantsNotUpdatedAtCourtNotificationToQueue(
        theCase,
        user,
      )
    }

    return true
  }

  async isDefendantInActiveCustody(defendants?: Defendant[]): Promise<boolean> {
    if (
      !defendants ||
      !defendants[0]?.nationalId ||
      defendants[0]?.noNationalId
    ) {
      return false
    }

    return this.defendantRepositoryService.existsInActiveCustody(
      defendants[0].nationalId,
    )
  }

  async deliverRequestDefendantToCourt(
    theCase: Case,
    defendant: Defendant,
    user: User,
  ): Promise<DeliverResponse> {
    if (!this.hasValidDefendantNationalIdForCourtDelivery(defendant)) {
      // The court system cannot look the defendant up, so the court is asked
      // to verify the defendants by hand.
      this.addMessagesForSendDefendantsNotUpdatedAtCourtNotificationToQueue(
        theCase,
        user,
      )

      return { delivered: true }
    }

    try {
      await this.courtService.updateRequestCaseWithDefendant(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        defendant.nationalId,
        defendant.defenderName,
        defendant.defenderEmail,
      )

      return { delivered: true }
    } catch (reason) {
      this.logger.error(
        `Failed to deliver defendant ${defendant.id} of request case ${theCase.id} to court`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverIndictmentDefendantToCourt(
    theCase: Case,
    defendant: Defendant,
    user: User,
  ): Promise<DeliverResponse> {
    return this.courtService
      .updateIndictmentCaseWithDefenderInfo(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        defendant.nationalId,
        defendant.defenderName,
        defendant.defenderEmail,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update defendant info for defendant ${defendant.id} of indictment case ${theCase.id}`,
          { reason },
        )

        return { delivered: false }
      })
  }

  /**
   * The defender's firm. It lives in the lawyer register rather than on the
   * defendant, and only for a defender picked out of that register - one typed
   * in by hand has no national id to find them by. The defendant is worth
   * sending without the firm, so a lookup that finds nothing is not an error.
   * A lookup that fails for any other reason is: the delivery is tried again
   * rather than sent without a firm the register may hold.
   */
  private async getDefenderPractice(
    nationalId?: string,
  ): Promise<string | undefined> {
    if (!nationalId) {
      return undefined
    }

    try {
      const lawyer = await this.lawyerRegistryService.getByNationalId(
        nationalId,
      )

      return presentValue(lawyer.practice)
    } catch (error) {
      if (error instanceof NotFoundException) {
        return undefined
      }

      throw error
    }
  }

  // One defendant of a verdict appeal as a party before the court of appeals:
  // who they are, the defender who represents them on the appeal and whether
  // they appealed the verdict themselves.
  async deliverDefendantToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    defendant: Defendant,
    user?: User,
  ): Promise<DeliverResponse> {
    if (appealCase.appealType !== AppealCaseType.VERDICT) {
      return { delivered: true }
    }

    const defender = getVerdictAppealDefender(defendant)

    try {
      const defenderPractice = await this.getDefenderPractice(
        defender?.nationalId,
      )

      await this.courtService.updateVerdictAppealCaseWithDefendant(
        user,
        theCase.id,
        appealCase.appealCaseNumber,
        {
          id: defendant.id,
          nationalId: defendant.nationalId ?? undefined,
          name: defendant.name ?? undefined,
        },
        defender && { ...defender, practice: defenderPractice },
        hasStandingVerdictAppeal(appealCase, defendant.id, 'DEFENCE'),
      )

      return { delivered: true }
    } catch (reason) {
      this.logger.error(
        `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with defendant ${defendant.id}`,
        { reason },
      )

      return { delivered: false }
    }
  }
}
