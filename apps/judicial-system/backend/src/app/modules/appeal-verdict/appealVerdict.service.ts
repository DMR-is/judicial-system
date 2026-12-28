import { Base64 } from 'js-base64'
import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import {
  formatDate,
  getVerdictServiceStatusText,
} from '@judicial/judicial-system/formatters'
import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseState,
  CaseFileCategory,
  DocumentDeliveryReceiverType,
  DocumentDeliverySupplementCode,
  InstitutionType,
  isStandingVerdictAppellant,
  isVerdictInfoChanged,
  PoliceFileTypeCode,
  ServiceRequirement,
  type User,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { nowFactory } from '../../factories'
import { getCaseFileHash } from '../../formatters'
import { queueMessagesAfterCommit, registerAfterCommit } from '../../middleware'
import {
  getVerdictAppealDefender,
  standingVerdictAppellants,
} from '../appeal-case'
import { EventService } from '../event'
import { FileService } from '../file'
import { LawyerRegistryService } from '../lawyer-registry/lawyerRegistry.service'
import { isFileTooLargeForPolice, PoliceService } from '../police'
import {
  AppealCase,
  AppealVerdict,
  AppealVerdictRepositoryService,
  Case,
  CaseRepositoryService,
  Defendant,
  InstitutionRepositoryService,
} from '../repository'
import { InternalUpdateAppealVerdictDto } from './dto/internalUpdateAppealVerdict.dto'
import { PoliceUpdateAppealVerdictDto } from './dto/policeUpdateAppealVerdict.dto'
import { UpdateAppealVerdictDto } from './dto/updateAppealVerdict.dto'
import { DeliverResponse } from './models/deliver.response'

// A NOT_APPLICABLE row must record the defendant's appeal decision before it
// can be confirmed. A row created to record an acquittal or an appeal to the
// supreme court has no service decision yet.
const isServiceDecisionComplete = (appealVerdict: AppealVerdict): boolean => {
  switch (appealVerdict.serviceRequirement) {
    case ServiceRequirement.REQUIRED:
    case ServiceRequirement.NOT_REQUIRED:
      return true
    case ServiceRequirement.NOT_APPLICABLE:
      return Boolean(appealVerdict.appealDecision)
    default:
      return false
  }
}

// A REQUIRED verdict is handed to service once. A row already stamped as sent,
// or already with the police, is not queued again.
const needsHandOffToService = (appealVerdict: AppealVerdict): boolean =>
  appealVerdict.serviceRequirement === ServiceRequirement.REQUIRED &&
  !appealVerdict.sentToServiceDate &&
  !appealVerdict.externalPoliceDocumentId

@Injectable()
export class AppealVerdictService {
  constructor(
    private readonly appealVerdictRepositoryService: AppealVerdictRepositoryService,
    private readonly caseRepositoryService: CaseRepositoryService,
    private readonly institutionRepositoryService: InstitutionRepositoryService,
    private readonly fileService: FileService,
    private readonly policeService: PoliceService,
    private readonly lawyerRegistryService: LawyerRegistryService,
    private readonly eventService: EventService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  // The event announces a service status the database has accepted, so it is
  // posted after the request's transaction has committed and never for an
  // update that rolled back. A failed announcement is logged, not returned to
  // the caller.
  private announceServiceStatus(theCase: Case, appealVerdict: AppealVerdict) {
    const { serviceStatus, serviceDate } = appealVerdict

    if (!serviceStatus) {
      return
    }

    registerAfterCommit(() =>
      this.eventService.postEvent('APPEAL_VERDICT_SERVICE_STATUS', theCase, {
        Varnaraðili: appealVerdict.defendantId,
        Staða: getVerdictServiceStatusText(serviceStatus),
        Birt: formatDate(serviceDate, 'dd.MM.y HH:mm') ?? 'ekki skráð',
      }),
    )
  }

  findById(appealVerdictId: string, transaction?: Transaction) {
    return this.appealVerdictRepositoryService.findById(appealVerdictId, {
      transaction,
    })
  }

  async findByExternalPoliceDocumentId(externalPoliceDocumentId: string) {
    return this.appealVerdictRepositoryService.findByExternalPoliceDocumentId(
      externalPoliceDocumentId,
    )
  }

  // The verdict appeal behind a court of appeals verdict the office is about to
  // record something on: completed, and with the defendant as a party to it.
  private getCompletedVerdictAppeal(
    theCase: Case,
    defendantId: string,
  ): AppealCase {
    const appealCase = theCase.verdictAppealCase

    if (!appealCase) {
      throw new BadRequestException(
        `Case ${theCase.id} has no verdict appeal case`,
      )
    }

    if (appealCase.appealState !== AppealCaseState.COMPLETED) {
      throw new BadRequestException(
        `Verdict appeal case ${appealCase.id} must be completed before anything can be recorded on the COA verdict`,
      )
    }

    // The court of appeals verdict counts only for the defendants party to the
    // appeal; the others keep the district court verdict and its record.
    if (!isStandingVerdictAppellant(appealCase.appealEventLogs, defendantId)) {
      throw new BadRequestException(
        `Defendant ${defendantId} is not a party to verdict appeal case ${appealCase.id}`,
      )
    }

    return appealCase
  }

  // Records whether the court of appeals verdict acquitted the defendant. The
  // record is independent of the verdict's service, so it may create the row
  // before a service decision exists and stays writable after it is sent.
  async updateAcquittal(
    theCase: Case,
    defendantId: string,
    isAcquittedByPublicProsecutionOffice: boolean,
    transaction: Transaction,
  ): Promise<AppealVerdict | null> {
    const appealCase = this.getCompletedVerdictAppeal(theCase, defendantId)

    const existing =
      await this.appealVerdictRepositoryService.findByDefendantIdForUpdate(
        defendantId,
        { transaction },
      )

    if (existing) {
      return this.appealVerdictRepositoryService.update(
        existing.id,
        { isAcquittedByPublicProsecutionOffice },
        { transaction },
      )
    }

    // No row means no acquittal is recorded, which is what the caller asks
    // for. Creating one would leave a row with nothing on it.
    if (!isAcquittedByPublicProsecutionOffice) {
      return null
    }

    return this.appealVerdictRepositoryService.create(
      {
        caseId: theCase.id,
        appealCaseId: appealCase.id,
        defendantId,
        isAcquittedByPublicProsecutionOffice,
      },
      { transaction },
    )
  }

  // Records whether the court of appeals verdict on the defendant has been
  // appealed to the supreme court, as the time the office marked it. Like the
  // acquittal the record is independent of the verdict's service, so it may
  // create the row before a service decision exists.
  async updateSupremeCourtAppeal(
    theCase: Case,
    defendant: Defendant,
    isAppealedToSupremeCourt: boolean,
    transaction: Transaction,
  ): Promise<AppealVerdict | null> {
    const appealCase = this.getCompletedVerdictAppeal(theCase, defendant.id)

    // A verdict that is being enforced, or never will be, is not one that is
    // appealed. The record can always be removed.
    if (
      isAppealedToSupremeCourt &&
      (defendant.isSentToPrisonAdmin || defendant.isClosedWithoutEnforcement)
    ) {
      throw new BadRequestException(
        `The COA verdict of defendant ${defendant.id} has been sent to the prison admin or closed without enforcement`,
      )
    }

    const existing =
      await this.appealVerdictRepositoryService.findByDefendantIdForUpdate(
        defendant.id,
        { transaction },
      )

    if (existing) {
      // Marking a marked verdict again must not move the date.
      if (isAppealedToSupremeCourt && existing.appealDate) {
        return existing
      }

      return this.appealVerdictRepositoryService.update(
        existing.id,
        { appealDate: isAppealedToSupremeCourt ? nowFactory() : null },
        { transaction },
      )
    }

    // No row means no appeal is recorded, which is what the caller asks for.
    if (!isAppealedToSupremeCourt) {
      return null
    }

    return this.appealVerdictRepositoryService.create(
      {
        caseId: theCase.id,
        appealCaseId: appealCase.id,
        defendantId: defendant.id,
        appealDate: nowFactory(),
      },
      { transaction },
    )
  }

  // Staff record the service decision before the verdict is sent. Not-required
  // outcomes never go to LOKE, so this persists the row without queuing a
  // delivery; confirmServiceDecision is the only path that hands a verdict to
  // police.
  async update(
    theCase: Case,
    defendantId: string,
    dto: UpdateAppealVerdictDto,
    transaction: Transaction,
  ): Promise<AppealVerdict> {
    const appealCase = theCase.verdictAppealCase

    if (!appealCase) {
      throw new BadRequestException(
        `Case ${theCase.id} has no verdict appeal case`,
      )
    }

    if (appealCase.appealState !== AppealCaseState.COMPLETED) {
      throw new BadRequestException(
        `Verdict appeal case ${appealCase.id} must be completed before the COA verdict service decision can be updated`,
      )
    }

    const isStandingAppellant = standingVerdictAppellants(appealCase).some(
      (appellant) => appellant.defendantId === defendantId,
    )

    if (!isStandingAppellant) {
      throw new BadRequestException(
        `Defendant ${defendantId} is not a party to verdict appeal case ${appealCase.id}`,
      )
    }

    // Lock before reading externalPoliceDocumentId so a concurrent deliver
    // that just wrote the police id cannot be overwritten by this update.
    const existing =
      await this.appealVerdictRepositoryService.findByDefendantIdForUpdate(
        defendantId,
        { transaction },
      )

    // Once LOKE has the document the police own the row.
    if (existing?.externalPoliceDocumentId) {
      throw new BadRequestException(
        `Appeal verdict for defendant ${defendantId} has already been sent to service and can no longer be updated`,
      )
    }

    // The attempt date is committed before LOKE is called. A correction after
    // that would leave the retry sending a decision staff had just withdrawn.
    if (existing?.policeDeliveryAttemptedDate) {
      throw new BadRequestException(
        `Appeal verdict for defendant ${defendantId} is already being sent to service and can no longer be corrected`,
      )
    }

    // Confirmation locks the decision until staff clear it via
    // correct-decision. The UI disables radios after confirm; this keeps a
    // direct PATCH honest too.
    if (existing?.serviceDecisionConfirmedDate) {
      throw new BadRequestException(
        `Appeal verdict for defendant ${defendantId} has a confirmed service decision and can no longer be updated`,
      )
    }

    const serviceRequirement =
      dto.serviceRequirement ?? existing?.serviceRequirement ?? undefined

    // An appeal decision only applies when the verdict needs no service, and
    // information for the defendant only applies when it is served.
    const appealDecision =
      serviceRequirement &&
      serviceRequirement !== ServiceRequirement.NOT_APPLICABLE
        ? null
        : dto.appealDecision
    const serviceInformationForDefendant =
      serviceRequirement && serviceRequirement !== ServiceRequirement.REQUIRED
        ? null
        : dto.serviceInformationForDefendant

    // Correcting away from REQUIRED must clear the send stamp so a queued
    // delivery that later no-ops (see deliver) cannot leave the UI locked.
    const clearSentToServiceDate =
      dto.serviceRequirement !== undefined &&
      dto.serviceRequirement !== ServiceRequirement.REQUIRED &&
      existing?.sentToServiceDate

    const data = {
      ...(dto.serviceRequirement !== undefined && {
        serviceRequirement: dto.serviceRequirement,
      }),
      ...(appealDecision !== undefined && { appealDecision }),
      ...(serviceInformationForDefendant !== undefined && {
        serviceInformationForDefendant,
      }),
    }

    // sentToServiceDate: null is update-only (CreateAppealVerdict rejects
    // null).
    return existing
      ? this.appealVerdictRepositoryService.update(
          existing.id,
          {
            ...data,
            ...(clearSentToServiceDate && { sentToServiceDate: null }),
          },
          { transaction },
        )
      : this.appealVerdictRepositoryService.create(
          {
            caseId: theCase.id,
            appealCaseId: appealCase.id,
            defendantId,
            ...data,
          },
          { transaction },
        )
  }

  // Confirming stamps every standing appellant's row and, in the same
  // transaction, hands each REQUIRED verdict that has not been sent yet to
  // service. Deliveries are only queued after commit, so a failed confirm never
  // leaves a verdict on its way to police while the decision stays unconfirmed.
  async confirmServiceDecision(
    theCase: Case,
    user: User,
    transaction: Transaction,
  ): Promise<AppealVerdict[]> {
    const standingDefendantIds = this.getStandingDefendantIds(theCase)
    const confirmedDate = new Date()
    const confirmed: AppealVerdict[] = []

    for (const defendantId of standingDefendantIds) {
      const existing =
        await this.appealVerdictRepositoryService.findByDefendantIdForUpdate(
          defendantId,
          { transaction },
        )

      if (!existing || !isServiceDecisionComplete(existing)) {
        throw new BadRequestException(
          `Appeal verdict for defendant ${defendantId} must be decided before the service decision can be confirmed`,
        )
      }

      const handOffToService = needsHandOffToService(existing)

      if (handOffToService) {
        this.assertCanHandOffToService(theCase, defendantId)
      }

      const updated = await this.appealVerdictRepositoryService.update(
        existing.id,
        {
          serviceDecisionConfirmedDate: confirmedDate,
          ...(handOffToService && { sentToServiceDate: confirmedDate }),
        },
        { transaction },
      )

      if (handOffToService) {
        queueMessagesAfterCommit({
          type: MessageType.DELIVERY_TO_NATIONAL_COMMISSIONERS_OFFICE_APPEAL_VERDICT,
          user,
          caseId: theCase.id,
          elementId: updated.id,
        })
      }

      confirmed.push(updated)
    }

    return confirmed
  }

  // Clears the confirmation stamp when staff correct the decision so the
  // overview unlocks again after reload until they re-confirm. For rows not
  // yet with police, also clear the send stamp so a delivery already queued
  // at confirm drains without sending, and re-confirm can hand off again.
  async clearServiceDecisionConfirmation(
    theCase: Case,
    transaction: Transaction,
  ): Promise<AppealVerdict[]> {
    const standingDefendantIds = this.getStandingDefendantIds(theCase)
    const cleared: AppealVerdict[] = []

    for (const defendantId of standingDefendantIds) {
      const existing =
        await this.appealVerdictRepositoryService.findByDefendantIdForUpdate(
          defendantId,
          { transaction },
        )

      if (existing) {
        if (
          existing.policeDeliveryAttemptedDate &&
          !existing.externalPoliceDocumentId
        ) {
          throw new BadRequestException(
            `Appeal verdict for defendant ${defendantId} is already being sent to service and can no longer be corrected`,
          )
        }

        // Once LOKE owns the row the police document id stays. Only cancel a
        // pending send that has not been handed to LOKE yet.
        const clearPendingSend =
          !existing.externalPoliceDocumentId && existing.sentToServiceDate

        cleared.push(
          await this.appealVerdictRepositoryService.update(
            existing.id,
            {
              serviceDecisionConfirmedDate: null,
              ...(clearPendingSend && { sentToServiceDate: null }),
            },
            { transaction },
          ),
        )
      }
    }

    return cleared
  }

  private getStandingDefendantIds(theCase: Case): string[] {
    const appealCase = theCase.verdictAppealCase

    if (!appealCase) {
      throw new BadRequestException(
        `Case ${theCase.id} has no verdict appeal case`,
      )
    }

    // Completing the appeal stamps VERDICT_APPEAL_RULING. Sending earlier
    // would hand LOKE the unstamped file, and a row with an external police
    // id cannot be re-sent to correct it.
    if (appealCase.appealState !== AppealCaseState.COMPLETED) {
      throw new BadRequestException(
        `Verdict appeal case ${appealCase.id} must be completed before the COA verdict service decision can be confirmed`,
      )
    }

    const standingDefendantIds = standingVerdictAppellants(appealCase).map(
      (appellant) => appellant.defendantId,
    )

    if (standingDefendantIds.length === 0) {
      throw new BadRequestException(
        `Verdict appeal case ${appealCase.id} has no standing appellants to confirm`,
      )
    }

    return standingDefendantIds
  }

  private assertCanHandOffToService(theCase: Case, defendantId: string) {
    const rulingFile = theCase.caseFiles?.find(
      (caseFile) =>
        caseFile.category === CaseFileCategory.VERDICT_APPEAL_RULING,
    )

    if (!rulingFile) {
      throw new NotFoundException(
        `COA ruling file not found for case ${theCase.id}`,
      )
    }

    const defendant = theCase.defendants?.find((row) => row.id === defendantId)

    if (!defendant) {
      throw new BadRequestException(
        `Defendant ${defendantId} was not found on case ${theCase.id}`,
      )
    }

    if (defendant.noNationalId || !defendant.nationalId) {
      throw new BadRequestException(
        `National id is required for defendant ${defendantId} when sending a COA verdict to service`,
      )
    }
  }

  async deliverAppealVerdictToNationalCommissionersOffice({
    theCase,
    appealVerdict,
    user,
  }: {
    theCase: Case
    appealVerdict: AppealVerdict
    user: User
  }): Promise<DeliverResponse> {
    // Read and release the row before the S3 download. A later locked re-check
    // commits policeDeliveryAttemptedDate immediately before LOKE, so this
    // read must not still be holding the row.
    const locked = await this.sequelize.transaction(async (readTransaction) => {
      const row = await this.appealVerdictRepositoryService.findByIdForUpdate(
        appealVerdict.id,
        { transaction: readTransaction },
      )

      if (!row) {
        throw new NotFoundException(
          `Appeal verdict ${appealVerdict.id} was not found`,
        )
      }

      if (row.externalPoliceDocumentId) {
        return null
      }

      // Staff may correct the decision after confirm queues delivery but
      // before this read. Drain without sending in that case. The re-check
      // immediately before LOKE commits policeDeliveryAttemptedDate, and a
      // retry must call LOKE again even if the decision was corrected or
      // the police id write rolled back.
      if (
        !row.policeDeliveryAttemptedDate &&
        (row.serviceRequirement !== ServiceRequirement.REQUIRED ||
          !row.sentToServiceDate)
      ) {
        this.logger.info(
          `Skipping COA verdict delivery for appeal verdict ${row.id}: serviceRequirement=${row.serviceRequirement}, sentToServiceDate=${row.sentToServiceDate}`,
        )
        return null
      }

      return row
    })

    if (!locked) {
      return { delivered: true }
    }
    let deliveryAttemptCommitted = false

    if (theCase.verdictAppealCase?.appealState !== AppealCaseState.COMPLETED) {
      throw new BadRequestException(
        `Verdict appeal case ${
          theCase.verdictAppealCase?.id ?? 'unknown'
        } must be completed before the COA verdict can be delivered to national commissioners office`,
      )
    }

    const defendant = theCase.defendants?.find(
      (row) => row.id === locked.defendantId,
    )

    if (!defendant) {
      throw new NotFoundException(
        `Defendant ${locked.defendantId} was not found on case ${theCase.id}`,
      )
    }

    if (defendant.noNationalId || !defendant.nationalId) {
      throw new BadRequestException(
        `National id is required for defendant ${defendant.id} when delivering a COA verdict to national commissioners office`,
      )
    }

    try {
      const rulingFile = theCase.caseFiles?.find(
        (caseFile) =>
          caseFile.category === CaseFileCategory.VERDICT_APPEAL_RULING,
      )

      if (!rulingFile) {
        throw new NotFoundException(
          `COA ruling file not found for case ${theCase.id}`,
        )
      }

      const rulingPdf = await this.fileService.getCaseFileFromS3(
        theCase,
        rulingFile,
      )
      // Stamping writes the hash to the case-file row, not the in-memory
      // rulingFile. Hash the buffer that is actually sent so the appeal
      // verdict row matches the document LOKE received.
      const { hash, hashAlgorithm } = getCaseFileHash(rulingPdf)

      const appealCaseNumber =
        theCase.verdictAppealCase?.appealCaseNumber ?? theCase.courtCaseNumber
      const documentName = `Dómur Landsréttar í máli ${appealCaseNumber}`

      // Own transaction, committed before the attempt-date transaction, so
      // the ancestor read does not sit on a connection through LOKE.
      const originalAncestorCaseId = await this.sequelize.transaction(
        (ancestorTransaction) =>
          this.caseRepositoryService.findOriginalAncestorId(theCase, {
            transaction: ancestorTransaction,
          }),
      )

      const policeCaseNumbers = theCase.policeCaseNumbers?.filter(Boolean) ?? []

      // The court that delivered the verdict, which the police show as its
      // issuer. There is a single Court of Appeals institution.
      const [courtOfAppeals] =
        await this.institutionRepositoryService.findAllActive([
          InstitutionType.COURT_OF_APPEALS,
        ])

      if (!courtOfAppeals) {
        this.logger.warn(
          `No active Court of Appeals institution, so COA verdict ${locked.id} is delivered without court supplements`,
        )
      }

      const appealConclusion =
        theCase.verdictAppealCase?.appealConclusion?.trim()
      // The office of the prosecutor named below, so that the two belong to
      // the same institution. Without an appeal prosecutor, the office that
      // prosecuted the case.
      const prosecutorOffice = theCase.appealProsecutor
        ? theCase.appealProsecutor.institution?.name
        : theCase.prosecutorsOffice?.name
      // The defender who represents the defendant at the Court of Appeals:
      // the confirmed appeal defender, the district court's confirmed
      // defender until the Court of Appeals settles one, and no one once
      // counsel is waived.
      const defenderName = getVerdictAppealDefender(defendant)?.name

      // Re-read under the row lock after the S3 download. A correction that
      // committed in that gap drains the send. Committing the attempt date in
      // this same transaction means LOKE is only called once a correction can
      // no longer clear the send stamp. The order-by date comes from this
      // row, so a reconfirm during the download is the date police receive.
      const handedOffAt = await this.sequelize.transaction(
        async (sendTransaction) => {
          const current =
            await this.appealVerdictRepositoryService.findByIdForUpdate(
              locked.id,
              { transaction: sendTransaction },
            )

          if (!current || current.externalPoliceDocumentId) {
            return null
          }

          if (
            !current.policeDeliveryAttemptedDate &&
            (current.serviceRequirement !== ServiceRequirement.REQUIRED ||
              !current.sentToServiceDate)
          ) {
            this.logger.info(
              `Skipping COA verdict delivery for appeal verdict ${current.id}: serviceRequirement=${current.serviceRequirement}, sentToServiceDate=${current.sentToServiceDate}`,
            )
            return null
          }

          const attemptedAt = current.policeDeliveryAttemptedDate ?? new Date()

          if (!current.policeDeliveryAttemptedDate) {
            await this.appealVerdictRepositoryService.update(
              current.id,
              { policeDeliveryAttemptedDate: attemptedAt },
              { transaction: sendTransaction },
            )
          }

          // Prefer the confirm stamp. A retry keeps that same stamp because a
          // correction is rejected once the attempt date is set.
          return current.sentToServiceDate ?? attemptedAt
        },
      )

      if (!handedOffAt) {
        return { delivered: true }
      }

      deliveryAttemptCommitted = true

      const orderByDate = new Date(handedOffAt)
      orderByDate.setMonth(orderByDate.getMonth() + 2)

      const createdDocument = await this.policeService.createDocument({
        caseId: theCase.id,
        defendantId: defendant.id,
        user,
        documentName,
        documentFiles: [
          {
            name: rulingFile.name,
            documentBase64: Base64.btoa(rulingPdf.toString('binary')),
          },
        ],
        documentDates: [
          { code: 'ORDER_BY_DATE', value: orderByDate },
          ...(theCase.verdictAppealCase?.appealRulingDate
            ? [
                {
                  code: 'RULING_DATE',
                  value: theCase.verdictAppealCase.appealRulingDate,
                },
              ]
            : []),
        ],
        fileTypeCode: PoliceFileTypeCode.APPEAL_VERDICT,
        caseSupplements: [
          { code: 'RVG_CASE_ID', value: originalAncestorCaseId },
          { code: 'RVG_DOCUMENT_ID', value: locked.id },
          { code: 'RECEIVER_SSN', value: defendant.nationalId },
          {
            code: DocumentDeliverySupplementCode.RECEIVER_TYPE,
            value: DocumentDeliveryReceiverType.DEFENDANT,
          },
          ...(appealCaseNumber
            ? [
                {
                  code: 'VERDICT_COURT_CASE_NUMBER',
                  value: appealCaseNumber,
                },
              ]
            : []),
          ...(policeCaseNumbers.length
            ? [
                {
                  code: 'POLICE_CASE_NUMBERS',
                  value: policeCaseNumbers.join(','),
                },
              ]
            : []),
          ...(prosecutorOffice
            ? [{ code: 'PROSECUTOR_OFFICE', value: prosecutorOffice }]
            : []),
          ...(appealConclusion
            ? [{ code: 'RULING', value: appealConclusion }]
            : []),
          ...(courtOfAppeals?.name
            ? [{ code: 'COURT_INSTITUTION', value: courtOfAppeals.name }]
            : []),
          ...(courtOfAppeals?.address
            ? [{ code: 'COURT_ADDRESS', value: courtOfAppeals.address }]
            : []),
          ...(theCase.appealProsecutor?.name
            ? [
                {
                  code: 'PROSECUTOR_NAME',
                  value: theCase.appealProsecutor.name,
                },
              ]
            : []),
          ...(defenderName
            ? [{ code: 'DEFENDER_NAME', value: defenderName }]
            : []),
        ],
      })

      // Committed on its own. A failure here leaves the attempt date set, so
      // the retry calls LOKE again and can record the id.
      await this.sequelize.transaction((writeTransaction) =>
        this.appealVerdictRepositoryService.update(
          locked.id,
          {
            ...createdDocument,
            hash,
            hashAlgorithm,
          },
          { transaction: writeTransaction },
        ),
      )

      // Posted once the police document id is committed, and not awaited: a
      // failed announcement is logged and must not fail the delivery.
      this.eventService.postEvent(
        'APPEAL_VERDICT_DELIVERED_TO_POLICE',
        theCase,
        {
          Varnaraðili: defendant.id,
          'RLS auðkenni': createdDocument.externalPoliceDocumentId,
        },
      )

      return { delivered: true }
    } catch (error) {
      if (isFileTooLargeForPolice(error)) {
        // LOKE rejected the file, so the pre-call attempt date must not keep
        // leiðrétta from clearing the send stamp. A failed cleanup must retry:
        // reporting success would leave the date set and block another send.
        if (deliveryAttemptCommitted) {
          await this.sequelize.transaction(async (clearTransaction) => {
            await this.appealVerdictRepositoryService.update(
              locked.id,
              { policeDeliveryAttemptedDate: null },
              { transaction: clearTransaction },
            )
          })
        }

        return { delivered: true }
      }

      this.logger.error(
        'Error delivering appeal verdict to the national commissioners office',
        error,
      )

      // Reported to the Slack error channel, as a failed delivery of a district
      // court verdict is: a missing ruling file, S3, the police call or
      // recording the police id. The delivery is retried by the message
      // handler, so this fires once per retry.
      void this.eventService.postErrorEvent(
        'Villa við að senda dóm Landsréttar til RLS',
        {
          caseId: theCase.id,
          defendantId: defendant.id,
          appealVerdictId: locked.id,
        },
        error instanceof Error ? error : new Error(String(error)),
      )

      throw error
    }
  }

  // The defender a court of appeals verdict was served on, for its service
  // certificate. Before the court of appeals the defendant is represented by
  // the appeal defender, when one was settled, rather than the district one.
  async getDeliveredToDefenderName(
    defendant: Defendant,
    appealVerdict: AppealVerdict,
  ): Promise<string | undefined> {
    if (!appealVerdict.deliveredToDefenderNationalId) {
      return defendant.appealDefenderName ?? defendant.defenderName
    }

    // The police named the lawyer the verdict was served on. The certificate
    // is an official document, so it must not name any other lawyer: when the
    // registry does not hold that lawyer the certificate names no one.
    try {
      const deliveredToDefender =
        await this.lawyerRegistryService.getByNationalId(
          appealVerdict.deliveredToDefenderNationalId,
        )

      return deliveredToDefender.name
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error
      }

      this.logger.warn(
        `The lawyer registry does not hold the defender court of appeals verdict ${appealVerdict.id} was served on`,
      )

      return undefined
    }
  }

  async updatePoliceDelivery(
    theCase: Case,
    appealVerdict: AppealVerdict,
    update: PoliceUpdateAppealVerdictDto,
    transaction: Transaction,
  ): Promise<AppealVerdict> {
    // Same as district verdict police update: persist appealDecision from the
    // police payload without inventing an appealDate here.
    const updated = await this.appealVerdictRepositoryService.update(
      appealVerdict.id,
      {
        serviceStatus: update.serviceStatus,
        serviceDate: update.serviceDate,
        servedBy: update.servedBy,
        comment: update.comment,
        deliveredToDefenderNationalId: update.deliveredToDefenderNationalId,
        appealDecision: update.appealDecision,
      },
      { transaction },
    )

    if (updated.serviceStatus !== appealVerdict.serviceStatus) {
      this.announceServiceStatus(theCase, updated)
    }

    return updated
  }

  // The defendant's own decision from the app. Unlike update, which staff use
  // before the verdict is sent, this stays open after the police hold the
  // document and writes nothing but the appeal decision.
  async updateAppealDecision(
    appealVerdict: AppealVerdict,
    update: InternalUpdateAppealVerdictDto,
    transaction: Transaction,
  ): Promise<AppealVerdict> {
    return this.appealVerdictRepositoryService.update(
      appealVerdict.id,
      { appealDecision: update.appealDecision },
      { transaction },
    )
  }

  async syncServiceStatusesForCase(
    theCase: Case,
    user: User,
    getTransaction: () => Promise<Transaction>,
  ): Promise<AppealVerdict[]> {
    const rows = await this.appealVerdictRepositoryService.findByCaseId(
      theCase.id,
    )

    const pulls: Array<{
      appealVerdict: AppealVerdict
      update: {
        serviceStatus?: VerdictServiceStatus
        serviceDate?: Date
        servedBy?: string
        comment?: string
        deliveredToDefenderNationalId?: string
      }
    }> = []

    for (const appealVerdict of rows) {
      if (
        !appealVerdict.externalPoliceDocumentId ||
        appealVerdict.serviceStatus
      ) {
        continue
      }

      let policeInfo
      try {
        policeInfo = await this.policeService.getVerdictDocumentStatus(
          appealVerdict.externalPoliceDocumentId,
          user,
        )
      } catch (reason) {
        this.logger.warn(
          `Failed to sync status of appeal verdict ${appealVerdict.id}`,
          { reason },
        )
        continue
      }

      // PoliceDocumentInfo uses defenderNationalId; the appeal verdict row
      // stores deliveredToDefenderNationalId — map both ways at this boundary.
      if (
        !isVerdictInfoChanged(policeInfo, {
          serviceStatus: appealVerdict.serviceStatus ?? undefined,
          serviceDate: appealVerdict.serviceDate ?? undefined,
          servedBy: appealVerdict.servedBy ?? undefined,
          comment: appealVerdict.comment ?? undefined,
          defenderNationalId:
            appealVerdict.deliveredToDefenderNationalId ?? undefined,
        })
      ) {
        continue
      }

      pulls.push({
        appealVerdict,
        update: {
          serviceStatus: policeInfo.serviceStatus,
          serviceDate: policeInfo.serviceDate,
          servedBy: policeInfo.servedBy,
          comment: policeInfo.comment,
          deliveredToDefenderNationalId: policeInfo.defenderNationalId,
        },
      })
    }

    if (pulls.length === 0) {
      return []
    }

    const transaction = await getTransaction()
    const updated: AppealVerdict[] = []

    for (const pull of pulls) {
      const recorded =
        await this.appealVerdictRepositoryService.recordServiceStatusIfUnset(
          pull.appealVerdict.id,
          pull.update,
          { transaction },
        )

      if (recorded) {
        // The row had no service status until now, so any status is news.
        this.announceServiceStatus(theCase, recorded)

        updated.push(recorded)
      }
    }

    return updated
  }
}
