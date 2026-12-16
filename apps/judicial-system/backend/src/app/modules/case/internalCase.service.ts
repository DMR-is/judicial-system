import endOfDay from 'date-fns/endOfDay'
import format from 'date-fns/format'
import startOfDay from 'date-fns/startOfDay'
import subDays from 'date-fns/subDays'
import { option } from 'fp-ts'
import { filterMap } from 'fp-ts/lib/Array'
import { pipe } from 'fp-ts/lib/function'
import { Base64 } from 'js-base64'
import { Transaction } from 'sequelize'

import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import { formatCaseType } from '@judicial/judicial-system/formatters'
import {
  AppealCaseType,
  CaseFileCategory,
  CaseIndictmentRulingDecision,
  CaseOrigin,
  CaseState,
  CaseType,
  courtSubtypes,
  EventType,
  getAppealJudges,
  getIndictmentCasePoliceState,
  getStandingVerdictAppealEvents,
  getVerdictAppellantSide,
  isIndictmentCase,
  isProsecutionUser,
  isRequestCase,
  isRestrictionCase,
  restrictionCases,
  type User as TUser,
  UserRole,
  VERDICT_APPEAL_WINDOW_DAYS,
} from '@judicial/judicial-system/types'

import { nowFactory } from '../../factories'
import {
  getCourtRecordPdfAsBuffer,
  getCourtRecordPdfAsString,
  getCustodyNoticePdfAsString,
  getRequestPdfAsBuffer,
  getRequestPdfAsString,
  stripHtmlTags,
} from '../../formatters'
import { courtUpload, formatIcuMessage, notifications } from '../../messages'
import { getVerdictAppealSummonsIssuedDate } from '../appeal-case'
import { getLatestAppealVerdict } from '../appeal-verdict/getLatestAppealVerdict'
import { AwsS3Service } from '../aws-s3'
import {
  CourtDocumentFolder,
  CourtService,
  isFileTooLargeForCourt,
} from '../court'
import { buildIndictmentConclusionContent } from '../court/court.service'
import { DefendantService } from '../defendant'
import { EventService } from '../event'
import { FileService } from '../file'
import { IndictmentCountService } from '../indictment-count'
import {
  isFileTooLargeForPolice,
  PoliceDocument,
  PoliceDocumentType,
  PoliceService,
} from '../police'
import {
  AppealCase,
  AppealDecisionRepositoryService,
  AppealVerdict,
  Case,
  CaseArchiveRepositoryService,
  CaseRepositoryService,
  CaseStringRepositoryService,
  DateLog,
  Defendant,
  DefendantRepositoryService,
  EventLog,
} from '../repository'
import { SubpoenaService } from '../subpoena'
import { UserService } from '../user'
import { getLatestVerdict } from '../verdict/getLatestVerdict'
import { DeliverIndictmentConclusionDto } from './dto/deliverIndictmentConclusion.dto'
import { DeprecatedInternalCreateCaseDto } from './dto/deprecatedInternalCreateCase.dto'
import { InternalCreateCaseDto } from './dto/internalCreateCase.dto'
import { ArchiveResponse } from './models/archive.response'
import { CasePoliceStateResponse } from './models/casePoliceState.response'
import { DeliverResponse } from './models/deliver.response'
import { caseModuleConfig } from './case.config'
import {
  appealCaseEncryptionProperties,
  appealDecisionEncryptionProperties,
  caseEncryptionProperties,
  caseFileEncryptionProperties,
  caseStringEncryptionProperties,
  collectEncryptionProperties,
  defendantEncryptionProperties,
  indictmentCountEncryptionProperties,
  withArchivedRowId,
} from './caseArchive'
import { PdfService } from './pdf.service'
import {
  isServiceCertificateDue,
  wasAppealVerdictServiceCertificateDeliveredToPolice,
  wasVerdictServiceCertificateDeliveredToPolice,
} from './verdictServiceCertificateDelivery'

@Injectable()
export class InternalCaseService {
  private throttle = Promise.resolve(false)

  constructor(
    @Inject(forwardRef(() => CaseStringRepositoryService))
    private readonly caseStringRepositoryService: CaseStringRepositoryService,
    @Inject(forwardRef(() => CaseArchiveRepositoryService))
    private readonly caseArchiveRepositoryService: CaseArchiveRepositoryService,
    @Inject(forwardRef(() => AppealDecisionRepositoryService))
    private readonly appealDecisionRepositoryService: AppealDecisionRepositoryService,
    @Inject(caseModuleConfig.KEY)
    private readonly config: ConfigType<typeof caseModuleConfig>,
    @Inject(forwardRef(() => CaseRepositoryService))
    private readonly caseRepositoryService: CaseRepositoryService,
    @Inject(forwardRef(() => EventService))
    private readonly eventService: EventService,
    @Inject(forwardRef(() => AwsS3Service))
    private readonly awsS3Service: AwsS3Service,
    @Inject(forwardRef(() => CourtService))
    private readonly courtService: CourtService,
    @Inject(forwardRef(() => PoliceService))
    private readonly policeService: PoliceService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => IndictmentCountService))
    private readonly indictmentCountService: IndictmentCountService,
    @Inject(forwardRef(() => FileService))
    private readonly fileService: FileService,
    @Inject(forwardRef(() => DefendantService))
    private readonly defendantService: DefendantService,
    @Inject(forwardRef(() => DefendantRepositoryService))
    private readonly defendantRepositoryService: DefendantRepositoryService,
    @Inject(forwardRef(() => SubpoenaService))
    private readonly subpoenaService: SubpoenaService,
    @Inject(forwardRef(() => PdfService))
    private readonly pdfService: PdfService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  private async uploadSignedRulingPdfToCourt(
    theCase: Case,
    buffer: Buffer,
    user: TUser,
  ): Promise<boolean> {
    const fileName = formatIcuMessage(courtUpload.ruling, {
      courtCaseNumber: theCase.courtCaseNumber,
      date: format(nowFactory(), 'yyyy-MM-dd HH:mm'),
    })

    try {
      await this.courtService.createDocument(
        user,
        theCase.id,
        theCase.courtId,
        theCase.courtCaseNumber,
        CourtDocumentFolder.COURT_DOCUMENTS,
        fileName,
        `${fileName}.pdf`,
        'application/pdf',
        buffer,
      )

      return true
    } catch (error) {
      this.logger.warn(
        `Failed to upload signed ruling pdf to court for case ${theCase.id}`,
        { error },
      )

      // Do not retry an upload the court service will never accept
      return isFileTooLargeForCourt(error)
    }
  }

  private async uploadCourtRecordPdfToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
    buffer?: Buffer,
  ): Promise<boolean> {
    try {
      let pdf = buffer

      if (!pdf) {
        if (isIndictmentCase(theCase.type)) {
          pdf = await this.pdfService.getCourtRecordPdfForIndictmentCase(
            theCase,
            user,
            transaction,
          )
        } else {
          pdf = await getCourtRecordPdfAsBuffer(theCase)
        }
      }

      const fileName = formatIcuMessage(courtUpload.courtRecord, {
        courtCaseNumber: theCase.courtCaseNumber,
        date: format(nowFactory(), 'yyyy-MM-dd HH:mm'),
      })

      await this.courtService.createCourtRecord(
        user,
        theCase.id,
        theCase.courtId,
        theCase.courtCaseNumber,
        fileName,
        `${fileName}.pdf`,
        'application/pdf',
        pdf,
      )

      return true
    } catch (error) {
      // Log and ignore this error. The court record can be uploaded manually.
      this.logger.warn(
        `Failed to upload court record pdf to court for case ${theCase.id}`,
        { error },
      )

      // Do not retry an upload the court service will never accept
      return isFileTooLargeForCourt(error)
    }
  }

  private async uploadRequestPdfToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<boolean> {
    return getRequestPdfAsBuffer(theCase)
      .then((pdf) => {
        const fileName = formatIcuMessage(courtUpload.request, {
          caseType: formatCaseType(theCase.type),
          date: format(nowFactory(), 'yyyy-MM-dd HH:mm'),
        })

        return this.courtService.createDocument(
          user,
          theCase.id,
          theCase.courtId,
          theCase.courtCaseNumber,
          CourtDocumentFolder.REQUEST_DOCUMENTS,
          fileName,
          `${fileName}.pdf`,
          'application/pdf',
          pdf,
        )
      })
      .then(() => {
        return true
      })
      .catch((error) => {
        // Tolerate failure, but log error
        this.logger.warn(
          `Failed to upload request pdf to court for case ${theCase.id}`,
          { error },
        )

        // Do not retry an upload the court service will never accept
        return isFileTooLargeForCourt(error)
      })
  }

  private async uploadCourtRecordWorkingDocumentToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
    buffer?: Buffer,
  ): Promise<boolean> {
    try {
      let pdf = buffer

      if (!pdf) {
        if (isIndictmentCase(theCase.type)) {
          pdf = await this.pdfService.getCourtRecordPdfForIndictmentCase(
            theCase,
            user,
            transaction,
          )
        } else {
          pdf = await getCourtRecordPdfAsBuffer(theCase)
        }
      }

      const fileName = formatIcuMessage(courtUpload.courtRecord, {
        courtCaseNumber: theCase.courtCaseNumber,
        date: format(nowFactory(), 'yyyy-MM-dd HH:mm'),
      })

      await this.courtService.createDocument(
        user,
        theCase.id,
        theCase.courtId,
        theCase.courtCaseNumber,
        CourtDocumentFolder.WORKING_DOCUMENTS,
        fileName,
        `${fileName}.pdf`,
        'application/pdf',
        pdf,
      )

      return true
    } catch (error) {
      this.logger.warn(
        `Failed to upload court record working document to court for case ${theCase.id}`,
        { error },
      )

      // Do not retry an upload the court service will never accept
      return isFileTooLargeForCourt(error)
    }
  }

  private getSignedRulingPdf(theCase: Case) {
    return this.awsS3Service.getGeneratedRequestCaseObject(
      theCase.type,
      `${theCase.id}/ruling.pdf`,
    )
  }

  private getSignedCourtRecordPdf(theCase: Case) {
    return this.awsS3Service.getGeneratedRequestCaseObject(
      theCase.type,
      `${theCase.id}/courtRecord.pdf`,
    )
  }

  private async deliverSignedRulingPdfToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<boolean> {
    return this.getSignedRulingPdf(theCase)
      .then((pdf) => this.uploadSignedRulingPdfToCourt(theCase, pdf, user))
      .catch((reason) => {
        this.logger.error(
          `Faild to deliver the ruling for case ${theCase.id} to court`,
          { reason },
        )

        return false
      })
  }

  private async deliverSignedCourtRecordPdfToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<boolean> {
    return this.getSignedCourtRecordPdf(theCase)
      .then((pdf) =>
        this.uploadCourtRecordPdfToCourt(theCase, user, transaction, pdf),
      )
      .catch((reason) => {
        this.logger.error(
          `Failed to deliver the signed court record for case ${theCase.id} to court`,
          { reason },
        )

        return false
      })
  }

  async deprecatedCreate(
    caseToCreate: DeprecatedInternalCreateCaseDto,
    transaction: Transaction,
  ): Promise<Case> {
    const users = await this.userService
      .findByNationalId(caseToCreate.prosecutorNationalId)
      .catch(() => undefined)

    // TODO: Sync with LÖKE so we can select the correct user
    const creator = users?.find(
      (user) =>
        isProsecutionUser(user) &&
        (!caseToCreate.prosecutorsOfficeNationalId ||
          user.institution?.nationalId ===
            caseToCreate.prosecutorsOfficeNationalId),
    )

    if (!creator) {
      throw new BadRequestException(
        'Creating user not found or is not registered as a prosecution user',
      )
    }

    if (
      creator.role === UserRole.PROSECUTOR_REPRESENTATIVE &&
      !isIndictmentCase(caseToCreate.type)
    ) {
      throw new BadRequestException(
        'Creating user is registered as a representative and can only create indictments',
      )
    }

    const newCase = await this.caseRepositoryService.create(
      {
        ...caseToCreate,
        ...(isRequestCase(caseToCreate.type)
          ? {
              state: CaseState.NEW,
              courtId: creator.institution?.defaultCourtId,
            }
          : {
              state: CaseState.DRAFT,
              courtId: undefined,
              withCourtSessions: true,
            }),
        origin: CaseOrigin.LOKE,
        creatingProsecutorId: creator.id,
        prosecutorId:
          creator.role === UserRole.PROSECUTOR ? creator.id : undefined,
        prosecutorsOfficeId: creator.institution?.id,
        policeDefendantNationalId: caseToCreate.accusedNationalId,
      },
      { transaction },
    )

    if (isIndictmentCase(newCase.type)) {
      for (const policeCaseNumber of newCase.policeCaseNumbers) {
        await this.indictmentCountService.createWithPoliceCaseNumber(
          newCase.id,
          policeCaseNumber,
          transaction,
        )
      }
    }

    await this.defendantService.createForNewCase(
      newCase.id,
      {
        nationalId: caseToCreate.accusedNationalId,
        dateOfBirth: caseToCreate.accusedDOB,
        name: caseToCreate.accusedName,
        gender: caseToCreate.accusedGender,
        address: (caseToCreate.accusedAddress || '').trim(),
        citizenship: caseToCreate.citizenship,
      },
      transaction,
    )

    const theCase = await this.caseRepositoryService.findById(newCase.id, {
      transaction,
    })

    return theCase as Case
  }

  async create(
    caseToCreate: InternalCreateCaseDto,
    transaction: Transaction,
  ): Promise<Case> {
    const users = await this.userService
      .findByNationalId(caseToCreate.prosecutorNationalId)
      .catch(() => undefined)

    const creator = users?.find(
      (user) =>
        isProsecutionUser(user) &&
        (!caseToCreate.prosecutorsOfficeNationalId ||
          user.institution?.nationalId ===
            caseToCreate.prosecutorsOfficeNationalId),
    )

    if (!creator) {
      throw new BadRequestException(
        'Creating user not found or is not registered as a prosecution user',
      )
    }

    if (
      creator.role === UserRole.PROSECUTOR_REPRESENTATIVE &&
      !isIndictmentCase(caseToCreate.type)
    ) {
      throw new BadRequestException(
        'Creating user is registered as a representative and can only create indictments',
      )
    }

    const newCase = await this.caseRepositoryService.create(
      {
        ...caseToCreate,
        ...(isRequestCase(caseToCreate.type)
          ? {
              state: CaseState.NEW,
              courtId: creator.institution?.defaultCourtId,
            }
          : {
              state: CaseState.DRAFT,
              courtId: undefined,
              withCourtSessions: true,
            }),
        origin: CaseOrigin.LOKE,
        creatingProsecutorId: creator.id,
        prosecutorId:
          creator.role === UserRole.PROSECUTOR ? creator.id : undefined,
        prosecutorsOfficeId: creator.institution?.id,
      },
      { transaction },
    )

    if (isIndictmentCase(newCase.type)) {
      for (const policeCaseNumber of newCase.policeCaseNumbers) {
        await this.indictmentCountService.createWithPoliceCaseNumber(
          newCase.id,
          policeCaseNumber,
          transaction,
        )
      }
    }

    const theCase = await this.caseRepositoryService.findById(newCase.id, {
      transaction,
    })

    if (!theCase) {
      throw new NotFoundException('Case not found')
    }

    return theCase
  }

  async archive(transaction: Transaction): Promise<ArchiveResponse> {
    const theCase = await this.caseRepositoryService.findNextCaseToArchive(
      transaction,
    )

    if (!theCase) {
      return { caseArchived: false }
    }

    const [clearedCaseProperties, caseArchive] = collectEncryptionProperties(
      caseEncryptionProperties,
      theCase,
    )

    let appealCaseArchive: { [key: string]: unknown } | undefined
    if (theCase.appealCase) {
      const [clearedAppealCaseProperties, archive] =
        collectEncryptionProperties(
          appealCaseEncryptionProperties,
          theCase.appealCase,
        )

      appealCaseArchive = withArchivedRowId(theCase.appealCase, archive)
      Object.assign(clearedCaseProperties, clearedAppealCaseProperties)
    }

    const defendantsArchive = []
    for (const defendant of theCase.defendants ?? []) {
      const [clearedDefendantProperties, defendantArchive] =
        collectEncryptionProperties(defendantEncryptionProperties, defendant)
      defendantsArchive.push(withArchivedRowId(defendant, defendantArchive))

      await this.defendantService.updateDatabaseDefendant(
        theCase.id,
        defendant.id,
        clearedDefendantProperties,
        transaction,
      )
    }

    const caseFilesArchive = []
    for (const caseFile of theCase.caseFiles ?? []) {
      const [clearedCaseFileProperties, caseFileArchive] =
        collectEncryptionProperties(caseFileEncryptionProperties, caseFile)
      caseFilesArchive.push(withArchivedRowId(caseFile, caseFileArchive))

      await this.fileService.updateCaseFile(
        theCase.id,
        caseFile.id,
        clearedCaseFileProperties,
        transaction,
      )
    }

    const indictmentCountsArchive = []
    for (const count of theCase.indictmentCounts ?? []) {
      const [clearedIndictmentCountProperties, indictmentCountArchive] =
        collectEncryptionProperties(indictmentCountEncryptionProperties, count)
      indictmentCountsArchive.push(
        withArchivedRowId(count, indictmentCountArchive),
      )

      await this.indictmentCountService.update(
        theCase.id,
        count.id,
        clearedIndictmentCountProperties,
        transaction,
      )
    }

    const caseStringsArchive = []
    for (const caseString of theCase.caseStrings ?? []) {
      const [clearedCaseStringProperties, caseStringArchive] =
        collectEncryptionProperties(caseStringEncryptionProperties, caseString)
      caseStringsArchive.push(withArchivedRowId(caseString, caseStringArchive))

      await this.caseStringRepositoryService.updateByIdAndCase(
        caseString.id,
        theCase.id,
        clearedCaseStringProperties,
        { transaction },
      )
    }

    const appealDecisionsArchive = []
    for (const appealDecision of theCase.appealDecisions ?? []) {
      const [clearedAppealDecisionProperties, appealDecisionArchive] =
        collectEncryptionProperties(
          appealDecisionEncryptionProperties,
          appealDecision,
        )
      appealDecisionsArchive.push(
        withArchivedRowId(appealDecision, appealDecisionArchive),
      )

      await this.appealDecisionRepositoryService.update(
        appealDecision.id,
        clearedAppealDecisionProperties,
        { transaction },
      )
    }

    await this.caseArchiveRepositoryService.create(
      theCase.id,
      {
        archiveJson: JSON.stringify({
          ...caseArchive,
          appealCase: appealCaseArchive,
          defendants: defendantsArchive,
          caseFiles: caseFilesArchive,
          indictmentCounts: indictmentCountsArchive,
          caseStrings: caseStringsArchive,
          appealDecisions: appealDecisionsArchive,
        }),
      },
      { transaction },
    )

    await this.caseRepositoryService.update(
      theCase.id,
      { ...clearedCaseProperties, isArchived: true },
      { transaction },
    )

    this.eventService.postEvent('ARCHIVE', theCase)

    return { caseArchived: true }
  }

  async getIndictmentCaseDefendantsWithExpiredAppealDeadline(): Promise<
    { theCase: Case; defendant: Defendant }[]
  > {
    const cases =
      await this.caseRepositoryService.findIndictmentCasesForVerdictAppealDeadlineCheck()

    return cases.flatMap((theCase) =>
      pipe(
        theCase.defendants ?? [],
        filterMap((defendant) => {
          // Resolve the current verdict first; eligibility applies only to it.
          const latestVerdict = getLatestVerdict(defendant.verdicts)

          if (
            !latestVerdict ||
            wasVerdictServiceCertificateDeliveredToPolice(
              defendant.eventLogs,
              latestVerdict,
            ) ||
            !isServiceCertificateDue(latestVerdict)
          ) {
            return option.none
          }

          return option.some({ theCase, defendant })
        }),
      ),
    )
  }

  // The defendants whose court of appeals verdict was served and can no
  // longer be appealed to the Supreme Court, and whose service certificate
  // has not yet been sent to LÖKE. Whether the defendant appealed does not
  // matter, as for the district court verdict.
  async getIndictmentCaseDefendantsWithExpiredAppealVerdictAppealDeadline(): Promise<
    { theCase: Case; defendant: Defendant; appealVerdict: AppealVerdict }[]
  > {
    const cases =
      await this.caseRepositoryService.findIndictmentCasesForAppealVerdictServiceCertificateCheck()

    return cases.flatMap((theCase) =>
      pipe(
        theCase.defendants ?? [],
        filterMap((defendant) => {
          const appealVerdict = getLatestAppealVerdict(defendant.appealVerdicts)

          if (
            !appealVerdict ||
            wasAppealVerdictServiceCertificateDeliveredToPolice(
              defendant.eventLogs,
            ) ||
            !isServiceCertificateDue(appealVerdict)
          ) {
            return option.none
          }

          return option.some({ theCase, defendant, appealVerdict })
        }),
      ),
    )
  }

  async getCaseHearingArrangements(date: Date): Promise<Case[]> {
    return this.caseRepositoryService.findCasesWithHearingArrangementsOnDate(
      date,
    )
  }

  async deliverProsecutorToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.courtService
      .updateCaseWithProsecutor(
        user,
        theCase.id,
        theCase.courtId ?? '',
        theCase.courtCaseNumber ?? '',
        theCase.prosecutor?.nationalId ?? '',
        theCase.prosecutorsOffice?.nationalId ?? '',
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update case ${theCase.id} with prosecutor`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverIndictmentToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    return this.pdfService
      .getIndictmentPdf(theCase, transaction)
      .then(async (pdf) => {
        const fileName = formatIcuMessage(courtUpload.indictment, {
          courtCaseNumber: theCase.courtCaseNumber,
        })

        return this.courtService.createDocument(
          user,
          theCase.id,
          theCase.courtId,
          theCase.courtCaseNumber,
          CourtDocumentFolder.INDICTMENT_DOCUMENTS,
          fileName,
          `${fileName}.pdf`,
          'application/pdf',
          pdf,
        )
      })
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        // Tolerate failure, but log error
        this.logger.warn(
          `Failed to upload indictment pdf to court for case ${theCase.id}`,
          { reason },
        )

        // Do not retry an upload the court service will never accept
        return { delivered: isFileTooLargeForCourt(reason) }
      })
  }

  async deliverIndictmentInfoToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    const subtypeList = theCase.indictmentSubtypes
      ? Object.values(theCase.indictmentSubtypes).flat()
      : []

    const mappedSubtypes = subtypeList.flatMap((key) => courtSubtypes[key])
    const indictmentIssuedByProsecutorAndReceivedByCourt =
      EventLog.getEventLogDateByEventType(
        EventType.INDICTMENT_CONFIRMED,
        theCase.eventLogs,
      )

    return this.courtService
      .updateIndictmentCaseWithIndictmentInfo(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        indictmentIssuedByProsecutorAndReceivedByCourt,
        indictmentIssuedByProsecutorAndReceivedByCourt,
        theCase.policeCaseNumbers[0],
        mappedSubtypes,
        theCase.defendants?.map((defendant) => ({
          name: defendant.name,
          nationalId: defendant.nationalId,
        })),
        theCase.prosecutor
          ? {
              name: theCase.prosecutor.name,
              nationalId: theCase.prosecutor.nationalId,
              email: theCase.prosecutor.email,
            }
          : undefined,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update indictment case ${theCase.id} with indictment info`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverIndictmentAssignedRolesToCourt(
    theCase: Case,
    user: TUser,
    nationalId?: string,
  ): Promise<DeliverResponse> {
    const assignedRole =
      theCase.judge?.nationalId === nationalId
        ? {
            name: theCase.judge?.name,
            role: theCase.judge?.role,
          }
        : theCase.registrar?.nationalId === nationalId
        ? {
            name: theCase.registrar?.name,
            role: theCase.registrar?.role,
          }
        : {}

    return this.courtService
      .updateIndictmentCaseWithAssignedRoles(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        assignedRole,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update indictment case ${theCase.id} with assigned roles`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverIndictmentArraignmentDateToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    const arraignmentDate = DateLog.arraignmentDate(theCase.dateLogs)?.date
    return this.courtService
      .updateIndictmentCaseWithArraignmentDate(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        arraignmentDate,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update indictment case ${theCase.id} with the arraignment date`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverIndictmentCancellationNoticeToCourt(
    theCase: Case,
    withCourtCaseNumber: boolean,
    user: TUser,
  ): Promise<DeliverResponse> {
    const courtCaseNumber = withCourtCaseNumber && theCase.courtCaseNumber
    const caseNumber = courtCaseNumber || theCase.policeCaseNumbers.join(', ')

    return this.courtService
      .updateIndictmentCaseWithCancellationNotice(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        formatIcuMessage(notifications.courtRevokedIndictmentEmail.subject, {
          courtCaseNumber: courtCaseNumber || 'NONE',
        }),
        stripHtmlTags(
          `${formatIcuMessage(notifications.courtRevokedIndictmentEmail.body, {
            prosecutorsOffice: theCase.creatingProsecutor?.institution?.name,
            caseNumber,
          })} ${formatIcuMessage(notifications.emailTail, {
            linkStart: `<a href="${this.config.clientUrl}">`,
            linkEnd: '</a>',
          })}`,
        ),
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update indictment case ${theCase.id} with cancellation notice`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverIndictmentConclusionToCourt(
    theCase: Case,
    user: TUser,
    deliverDto: DeliverIndictmentConclusionDto,
  ): Promise<DeliverResponse> {
    if (!theCase.courtCaseNumber || !theCase.court?.name) {
      return { delivered: false }
    }

    if (deliverDto.splitCaseNumber && deliverDto.defendantId) {
      const allowedCaseIds = [
        theCase.id,
        ...(theCase.splitCases?.map((splitCase) => splitCase.id) ?? []),
      ]

      const defendant = await this.defendantRepositoryService.findByIdInCases(
        deliverDto.defendantId,
        allowedCaseIds,
      )

      if (!defendant?.nationalId) {
        return { delivered: false }
      }

      const rulingDate =
        deliverDto.rulingDate ?? theCase.rulingDate ?? theCase.created

      if (!rulingDate) {
        return { delivered: false }
      }

      const content = buildIndictmentConclusionContent({
        courtCaseNumber: theCase.courtCaseNumber,
        rulingDate,
        defendantNationalId: defendant.nationalId,
        splitCaseNumber: deliverDto.splitCaseNumber,
      })

      return this.courtService
        .updateIndictmentCaseWithConclusion(
          user,
          theCase.id,
          theCase.court.name,
          theCase.courtCaseNumber,
          content,
          deliverDto.defendantId,
        )
        .then(() => ({ delivered: true }))
        .catch((reason) => {
          this.logger.error(
            `Failed to update indictment case ${theCase.id} with conclusion`,
            { reason },
          )

          return { delivered: false }
        })
    }

    if (
      deliverDto.defendantId &&
      deliverDto.indictmentRulingDecision &&
      deliverDto.rulingDate
    ) {
      const defendant = theCase.defendants?.find(
        (d) => d.id === deliverDto.defendantId,
      )

      if (!defendant?.nationalId) {
        return { delivered: false }
      }

      const content = buildIndictmentConclusionContent({
        courtCaseNumber: theCase.courtCaseNumber,
        indictmentRulingDecision: deliverDto.indictmentRulingDecision,
        rulingDate: deliverDto.rulingDate,
        defendantNationalId: defendant.nationalId,
      })

      return this.courtService
        .updateIndictmentCaseWithConclusion(
          user,
          theCase.id,
          theCase.court.name,
          theCase.courtCaseNumber,
          content,
          deliverDto.defendantId,
        )
        .then(() => ({ delivered: true }))
        .catch((reason) => {
          this.logger.error(
            `Failed to update indictment case ${theCase.id} with conclusion`,
            { reason },
          )

          return { delivered: false }
        })
    }

    if (!theCase.indictmentRulingDecision || !theCase.rulingDate) {
      return { delivered: false }
    }

    const wasAssignedToJudge =
      theCase.indictmentRulingDecision ===
      CaseIndictmentRulingDecision.WITHDRAWAL
        ? Boolean(theCase.judgeId) ||
          (await this.courtService.hasPriorIndictmentJudgeAssignment(
            theCase.id,
          ))
        : undefined

    const content = buildIndictmentConclusionContent({
      courtCaseNumber: theCase.courtCaseNumber,
      isCorrection: Boolean(theCase.rulingModifiedHistory),
      indictmentRulingDecision: theCase.indictmentRulingDecision,
      rulingDate: theCase.rulingDate,
      wasAssignedToJudge,
      judgeNationalId:
        theCase.indictmentRulingDecision ===
        CaseIndictmentRulingDecision.WITHDRAWAL
          ? theCase.judge?.nationalId
          : undefined,
      mergeCaseNumber:
        theCase.indictmentRulingDecision === CaseIndictmentRulingDecision.MERGE
          ? theCase.mergeCase?.courtCaseNumber ?? theCase.mergeCaseNumber
          : undefined,
    })

    return this.courtService
      .updateIndictmentCaseWithConclusion(
        user,
        theCase.id,
        theCase.court.name,
        theCase.courtCaseNumber,
        content,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update indictment case ${theCase.id} with conclusion`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverCaseFilesRecordToCourt(
    theCase: Case,
    policeCaseNumber: string,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.pdfService
      .getCaseFilesRecordPdf(theCase, policeCaseNumber)
      .then(async (pdf) => {
        const fileName = formatIcuMessage(courtUpload.caseFilesRecord, {
          policeCaseNumber,
        })

        return this.courtService.createDocument(
          user,
          theCase.id,
          theCase.courtId,
          theCase.courtCaseNumber,
          CourtDocumentFolder.CASE_DOCUMENTS,
          fileName,
          `${fileName}.pdf`,
          'application/pdf',
          pdf,
        )
      })
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        // Tolerate failure, but log reason
        this.logger.warn(
          `Failed to upload case files record pdf to court for case ${theCase.id}`,
          { reason },
        )

        // Do not retry an upload the court service will never accept
        return { delivered: isFileTooLargeForCourt(reason) }
      })
  }

  async deliverRequestToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.uploadRequestPdfToCourt(theCase, user).then((delivered) => ({
      delivered,
    }))
  }

  async deliverCourtRecordToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    return this.uploadCourtRecordPdfToCourt(theCase, user, transaction).then(
      (delivered) => ({ delivered }),
    )
  }

  async deliverCourtRecordWorkingDocumentToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    return this.uploadCourtRecordWorkingDocumentToCourt(
      theCase,
      user,
      transaction,
    ).then((delivered) => ({ delivered }))
  }

  async deliverSignedRulingToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.deliverSignedRulingPdfToCourt(theCase, user).then(
      (delivered) => ({ delivered }),
    )
  }

  async deliverSignedCourtRecordToCourt(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    return this.deliverSignedCourtRecordPdfToCourt(
      theCase,
      user,
      transaction,
    ).then((delivered) => ({ delivered }))
  }

  async deliverCaseConclusionToCourt(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.courtService
      .updateCaseWithConclusion(
        user,
        theCase.id,
        theCase.court?.name,
        theCase.courtCaseNumber,
        Boolean(theCase.rulingModifiedHistory),
        theCase.decision,
        theCase.rulingDate,
        isRestrictionCase(theCase.type) ? theCase.validToDate : undefined,
        theCase.type === CaseType.CUSTODY && theCase.isCustodyIsolation
          ? theCase.isolationToDate
          : undefined,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update case ${theCase.id} with conclusion`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverReceivedDateToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.courtService
      .updateAppealCaseWithReceivedDate(
        user,
        theCase.id,
        appealCase.appealCaseNumber,
        appealCase.appealReceivedByCourtDate,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with received date`,
          { reason },
        )

        return { delivered: false }
      })
  }

  async deliverDistrictCourtInfoToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    // The district court info is only sent for a verdict appeal
    if (appealCase.appealType !== AppealCaseType.VERDICT) {
      return { delivered: true }
    }

    try {
      await this.courtService.updateVerdictAppealCaseWithDistrictCourtInfo(
        user,
        theCase.id,
        appealCase.id,
        appealCase.appealCaseNumber,
        {
          districtCourtName: theCase.court?.name,
          districtCourtJudgeName: theCase.judge?.name,
          districtCourtJudgeEmail: theCase.judge?.email,
          districtCourtCaseNumber: theCase.courtCaseNumber,
          districtCourtRulingDate: theCase.rulingDate,
        },
      )

      return { delivered: true }
    } catch (reason) {
      this.logger.error(
        `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with district court info`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverAppealSummonsIssuedDateToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    // The appeal summons issued date is only sent for a verdict appeal
    if (appealCase.appealType !== AppealCaseType.VERDICT) {
      return { delivered: true }
    }

    const appealSummonsIssuedDate =
      getVerdictAppealSummonsIssuedDate(appealCase)

    // Without a summons both confirmed and sent there is no date to send
    if (!appealSummonsIssuedDate) {
      return { delivered: true }
    }

    try {
      await this.courtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate(
        user,
        theCase.id,
        appealCase.id,
        appealCase.appealCaseNumber,
        appealSummonsIssuedDate,
      )

      return { delivered: true }
    } catch (reason) {
      this.logger.error(
        `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with appeal summons issued date`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverAssignedRolesToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    // Presiding judge first; include every seated judge for the robot.
    const appealJudges = getAppealJudges(appealCase).map((judge) => ({
      nationalId: judge.nationalId,
      name: judge.name,
    }))

    return this.courtService
      .updateAppealCaseWithAssignedRoles(
        user,
        theCase.id,
        appealCase.appealType,
        appealCase.appealCaseNumber,
        appealCase.appealAssistant?.nationalId,
        appealCase.appealAssistant?.name,
        appealJudges,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with assigned roles`,
          { reason },
        )

        return { delivered: false }
      })
  }

  // The prosecution party of a verdict appeal. The prosecutor is the one
  // assigned to the appeal and, until one is, the reviewer who handled the
  // indictment.
  async deliverProsecutionToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    if (appealCase.appealType !== AppealCaseType.VERDICT) {
      return { delivered: true }
    }

    const prosecutor = theCase.appealProsecutor ?? theCase.indictmentReviewer
    const prosecutionAppealed = getStandingVerdictAppealEvents(
      appealCase.appealEventLogs,
    ).some(
      (eventLog) =>
        getVerdictAppellantSide(eventLog.userRole) === 'PROSECUTION',
    )

    try {
      await this.courtService.updateVerdictAppealCaseWithProsecution(
        user,
        theCase.id,
        appealCase.appealCaseNumber,
        prosecutor && {
          nationalId: prosecutor.nationalId,
          name: prosecutor.name,
          title: prosecutor.title,
          institutionName: prosecutor.institution?.name,
          mobileNumber: prosecutor.mobileNumber,
          email: prosecutor.email,
        },
        prosecutionAppealed,
      )

      return { delivered: true }
    } catch (reason) {
      this.logger.error(
        `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with prosecution`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverConclusionToCourtOfAppeals(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    // The court of appeals robot can only file the conclusion of a verdict
    // appeal under the case number the court has registered for it.
    if (
      appealCase.appealType === AppealCaseType.VERDICT &&
      !appealCase.appealCaseNumber
    ) {
      return { delivered: false }
    }

    return this.courtService
      .updateAppealCaseWithConclusion(
        user,
        theCase.id,
        appealCase.id,
        appealCase.appealType,
        appealCase.appealCaseNumber,
        Boolean(appealCase.appealRulingModifiedHistory),
        appealCase.appealRulingDecision,
        appealCase.appealRulingDate,
      )
      .then(() => ({ delivered: true }))
      .catch((reason) => {
        this.logger.error(
          `Failed to update appeal case ${appealCase.id} of case ${theCase.id} with conclusion`,
          { reason },
        )

        return { delivered: false }
      })
  }

  // Most callers run outside any transaction. The one that has opened one
  // passes it, so the ancestor read does not take a second connection while
  // that transaction is open.
  async deliverCaseToPoliceWithFiles(
    theCase: Case,
    user: TUser,
    courtDocuments: PoliceDocument[],
    options?: { transaction?: Transaction },
  ): Promise<boolean> {
    // Never call UpdateRVCase for cases that did not originate in LOKE
    if (theCase.origin !== CaseOrigin.LOKE) {
      return true
    }

    const policeCaseId =
      await this.caseRepositoryService.findOriginalAncestorId(theCase, options)

    const validToDate =
      (restrictionCases.includes(theCase.type) &&
        theCase.state === CaseState.ACCEPTED &&
        theCase.validToDate) ||
      nowFactory() // The API requires a date so we send now as a dummy date

    try {
      return await this.policeService.updatePoliceCase(
        user,
        policeCaseId,
        theCase.type,
        theCase.state === CaseState.CORRECTING
          ? CaseState.COMPLETED
          : theCase.state,
        theCase.policeCaseNumbers.length > 0
          ? theCase.policeCaseNumbers[0]
          : '',
        theCase.courtCaseNumber ?? '',
        theCase.policeDefendantNationalId ?? '',
        validToDate,
        theCase.conclusion ?? '', // Indictments do not have a conclusion
        courtDocuments,
        theCase.id,
      )
    } catch (reason) {
      // Do not retry an upload LÖKE will never accept
      return isFileTooLargeForPolice(reason)
    }
  }

  // Only updates the completed case in the police system.
  // The documents of a completed case are delivered one by one,
  // so that each of them can be retried on its own.
  async deliverCaseToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    try {
      const delivered = await this.deliverCaseToPoliceWithFiles(
        theCase,
        user,
        [],
      )

      return { delivered }
    } catch (reason) {
      // Tolerate failure, but log error
      this.logger.error(`Failed to deliver case ${theCase.id} to police`, {
        reason,
      })

      return { delivered: false }
    }
  }

  // Only updates the completed indictment case in the police system.
  // The documents of a completed indictment case are delivered one by one,
  // so that each of them can be retried on its own.
  async deliverIndictmentCaseToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    return this.deliverCaseToPolice(theCase, user)
  }

  async deliverRequestToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    try {
      const request = await getRequestPdfAsString(theCase)

      const delivered = await this.deliverCaseToPoliceWithFiles(theCase, user, [
        {
          type: PoliceDocumentType.RVKR,
          courtDocument: Base64.btoa(request),
        },
      ])

      return { delivered }
    } catch (reason) {
      // Tolerate failure, but log error
      this.logger.error(
        `Failed to deliver the request for case ${theCase.id} to police`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverCourtRecordToPolice(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    try {
      let courtRecord: string

      if (isIndictmentCase(theCase.type)) {
        const pdf = await this.pdfService.getCourtRecordPdfForIndictmentCase(
          theCase,
          user,
          transaction,
        )

        courtRecord = pdf.toString('binary')
      } else {
        courtRecord = await getCourtRecordPdfAsString(theCase)
      }

      const delivered = await this.deliverCaseToPoliceWithFiles(theCase, user, [
        {
          type: PoliceDocumentType.RVTB,
          courtDocument: Base64.btoa(courtRecord),
        },
      ])

      return { delivered }
    } catch (reason) {
      // Tolerate failure, but log error
      this.logger.error(
        `Failed to deliver the court record for case ${theCase.id} to police`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverCustodyNoticeToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    try {
      const custodyNotice = await getCustodyNoticePdfAsString(theCase)

      const delivered = await this.deliverCaseToPoliceWithFiles(theCase, user, [
        {
          type: PoliceDocumentType.RVVI,
          courtDocument: Base64.btoa(custodyNotice),
        },
      ])

      return { delivered }
    } catch (reason) {
      // Tolerate failure, but log error
      this.logger.error(
        `Failed to deliver the custody notice for case ${theCase.id} to police`,
        { reason },
      )

      return { delivered: false }
    }
  }

  async deliverIndictmentToPolice(
    theCase: Case,
    user: TUser,
    transaction: Transaction,
  ): Promise<DeliverResponse> {
    try {
      const file = await this.pdfService.getIndictmentPdf(theCase, transaction)

      const policeDocuments = [
        {
          type: PoliceDocumentType.RVAS,
          courtDocument: Base64.btoa(file.toString('binary')),
        },
      ]

      const delivered = await this.deliverCaseToPoliceWithFiles(
        theCase,
        user,
        policeDocuments,
        { transaction },
      )

      return { delivered }
    } catch (error) {
      // Tolerate failure, but log error
      this.logger.error(
        `Failed to deliver indictment for case ${theCase.id} to police`,
        { error },
      )

      return { delivered: false }
    }
  }

  async deliverCaseFilesRecordToPolice(
    theCase: Case,
    policeCaseNumber: string,
    user: TUser,
  ): Promise<DeliverResponse> {
    const delivered = await this.pdfService
      .getCaseFilesRecordPdf(theCase, policeCaseNumber)
      .then((pdf) =>
        this.deliverCaseToPoliceWithFiles(theCase, user, [
          {
            type: PoliceDocumentType.RVMG,
            courtDocument: Base64.btoa(pdf.toString('binary')),
          },
        ]),
      )
      .catch((error) => {
        // Tolerate failure, but log error
        this.logger.warn(
          `Failed to deliver case files record pdf to police for case ${theCase.id}`,
          { error },
        )

        return false
      })

    return { delivered }
  }

  async deliverSignedCourtRecordToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    const delivered = await this.getSignedCourtRecordPdf(theCase)
      .then((pdf) =>
        this.deliverCaseToPoliceWithFiles(theCase, user, [
          {
            type: PoliceDocumentType.RVTB,
            courtDocument: Base64.btoa(pdf.toString('binary')),
          },
        ]),
      )
      .catch((reason) => {
        // Tolerate failure, but log error
        this.logger.error(
          `Failed to deliver signed court record for case ${theCase.id} to police`,
          { reason },
        )

        return false
      })

    return { delivered }
  }

  async deliverSignedRulingToPolice(
    theCase: Case,
    user: TUser,
  ): Promise<DeliverResponse> {
    const delivered = await this.getSignedRulingPdf(theCase)
      .then((pdf) =>
        this.deliverCaseToPoliceWithFiles(theCase, user, [
          {
            type: PoliceDocumentType.RVUR,
            courtDocument: Base64.btoa(pdf.toString('binary')),
          },
        ]),
      )
      .catch((reason) => {
        // Tolerate failure, but log error
        this.logger.error(
          `Failed to deliver signed ruling for case ${theCase.id} to police`,
          { reason },
        )

        return false
      })

    return { delivered }
  }

  async deliverAppealToPolice(
    theCase: Case,
    appealCase: AppealCase,
    user: TUser,
  ): Promise<DeliverResponse> {
    const delivered = await Promise.all(
      theCase.caseFiles
        ?.filter(
          (file) =>
            file.rulingFileId === appealCase.rulingFileId &&
            file.category === CaseFileCategory.APPEAL_RULING,
        )
        .map(async (caseFile) => {
          const file = await this.fileService.getCaseFileFromS3(
            theCase,
            caseFile,
          )

          return {
            type: PoliceDocumentType.RVUL,
            courtDocument: Base64.btoa(file.toString('binary')),
          }
        }) ?? [],
    )
      .then(async (courtDocuments) =>
        this.deliverCaseToPoliceWithFiles(theCase, user, courtDocuments),
      )
      .catch((reason) => {
        // Tolerate failure, but log error
        this.logger.error(
          `Failed to deliver appeal ruling for appeal case ${appealCase.id} of case ${theCase.id} to police`,
          { reason },
        )

        return false
      })

    return { delivered }
  }

  // As this is only currently used by the digital mailbox API
  // we will only return indictment cases that have a court date
  async getAllDefendantIndictmentCases(nationalId: string): Promise<Case[]> {
    return this.caseRepositoryService.findDefendantIndictmentCases(nationalId)
  }

  async findByIdAndDefendantNationalId(
    caseId: string,
    defendantNationalId: string,
  ): Promise<Case> {
    // This only selects defendants with the given national id, other
    // defendants are not included
    const theCase =
      await this.caseRepositoryService.findIndictmentCaseByIdAndDefendantNationalId(
        caseId,
        defendantNationalId,
      )

    if (!theCase) {
      throw new NotFoundException(`Case ${caseId} does not exist`)
    }

    return theCase
  }

  async findByIdAndCivilClaimantNationalId(
    caseId: string,
    civilClaimantNationalId: string,
  ): Promise<Case> {
    const theCase =
      await this.caseRepositoryService.findIndictmentCaseByIdAndCivilClaimantNationalId(
        caseId,
        civilClaimantNationalId,
      )

    if (!theCase) {
      throw new NotFoundException(`Case ${caseId} does not exist`)
    }

    return theCase
  }

  async getDefendantIndictmentCase(
    theCase: Case,
    defendantNationalId: string,
    transaction: Transaction,
  ): Promise<Case> {
    // The case only includes the relevant defendant, this is safe
    const defendant = theCase.defendants?.[0]

    if (!defendant) {
      // This should not happen as we always search for cases with a defendant
      // national id
      return theCase
    }

    const subpoena = defendant?.subpoenas?.[0]

    if (!subpoena) {
      return theCase
    }

    const latestSubpoena = await this.subpoenaService.getSubpoena(
      theCase,
      defendant,
      subpoena,
      transaction,
    )

    if (latestSubpoena === subpoena) {
      // The subpoena was up to date
      return theCase
    }

    return this.findByIdAndDefendantNationalId(theCase.id, defendantNationalId)
  }

  countIndictmentsWaitingForConfirmation(prosecutorsOfficeId: string) {
    return this.caseRepositoryService.countIndictmentsAwaitingConfirmationForProsecutorsOffice(
      prosecutorsOfficeId,
    )
  }

  async getCasePoliceState(theCase: Case): Promise<CasePoliceStateResponse> {
    const liveCase = await this.caseRepositoryService.findLiveDescendantCase(
      theCase,
    )

    return {
      state: getIndictmentCasePoliceState(liveCase.state),
    }
  }

  async getIndictmentCasesWithVerdictAppealDeadlineOnTargetDate(
    indictmentReviewerId: string,
    targetDate: Date,
  ) {
    const targetRulingDate = subDays(targetDate, VERDICT_APPEAL_WINDOW_DAYS)
    const start = startOfDay(targetRulingDate)
    const end = endOfDay(targetRulingDate)

    return this.caseRepositoryService.findIndictmentCasesAwaitingReviewByRulingDate(
      indictmentReviewerId,
      start,
      end,
    )
  }
}
