import formatISO from 'date-fns/formatISO'
import { Base64 } from 'js-base64'
import { ConfidentialClientApplication } from '@azure/msal-node'

import {
  Inject,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common'

import { EmailService } from '@judicial/email-service'
import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import { CourtClientService } from '@judicial/judicial-system/court-client'
import { sanitize } from '@judicial/judicial-system/formatters'
import type {
  Subtype,
  User,
  UserDescriptor,
} from '@judicial/judicial-system/types'
import {
  AppealCaseRulingDecision,
  AppealCaseType,
  CaseDecision,
  CaseFileCategory,
  CaseIndictmentRulingDecision,
  CaseType,
  courtSubtypes,
  IndictmentSubtypeMap,
  isIndictmentCase,
  PUBLIC_PROSECUTORS_OFFICE_NAME,
  UserRole,
} from '@judicial/judicial-system/types'

import { EventService } from '../event'
import {
  Case,
  CaseRepositoryService,
  RobotLogRepositoryService,
} from '../repository'
import { courtModuleConfig } from './court.config'

export enum CourtDocumentFolder {
  REQUEST_DOCUMENTS = 'Krafa og greinargerð',
  INDICTMENT_DOCUMENTS = 'Ákæra og greinargerð',
  CASE_DOCUMENTS = 'Gögn málsins',
  COURT_DOCUMENTS = 'Dómar, úrskurðir og Þingbók',
  APPEAL_DOCUMENTS = 'Kæra til Landsréttar',
  SUBPOENA_DOCUMENTS = 'Boðanir',
  WORKING_DOCUMENTS = 'Vinnugögn',
}

enum RobotEmailType {
  CASE_CONCLUSION = 'CASE_CONCLUSION',
  APPEAL_CASE_RECEIVED_DATE = 'APPEAL_CASE_RECEIVED_DATE',
  APPEAL_CASE_ASSIGNED_ROLES = 'APPEAL_CASE_ASSIGNED_ROLES',
  APPEAL_CASE_CONCLUSION = 'APPEAL_CASE_CONCLUSION',
  APPEAL_CASE_FILE = 'APPEAL_CASE_FILE',
  VERDICT_APPEAL_CASE_FILE = 'VERDICT_APPEAL_CASE_FILE',
  VERDICT_APPEAL_CIVIL_CLAIMANT_SPOKESPERSON = 'VERDICT_APPEAL_CIVIL_CLAIMANT_SPOKESPERSON',
  VERDICT_APPEAL_CONCLUSION = 'VERDICT_APPEAL_CONCLUSION',
  VERDICT_APPEAL_STATEMENT_DEADLINE = 'VERDICT_APPEAL_STATEMENT_DEADLINE',
  VERDICT_APPEAL_PROSECUTION = 'VERDICT_APPEAL_PROSECUTION',
  VERDICT_APPEAL_DEFENDANT = 'VERDICT_APPEAL_DEFENDANT',
  VERDICT_APPEAL_CASE_DISTRICT_COURT_INFO = 'VERDICT_APPEAL_CASE_DISTRICT_COURT_INFO',
  VERDICT_APPEAL_CASE_APPEAL_SUMMONS_ISSUED_DATE = 'VERDICT_APPEAL_CASE_APPEAL_SUMMONS_ISSUED_DATE',
  NEW_INDICTMENT_INFO = 'INDICTMENT_INFO',
  INDICTMENT_CASE_ASSIGNED_ROLES = 'INDICTMENT_CASE_ASSIGNED_ROLES',
  INDICTMENT_CASE_ARRAIGNMENT_DATE = 'INDICTMENT_CASE_ARRAIGNMENT_DATE',
  INDICTMENT_CASE_DEFENDER_INFO = 'INDICTMENT_CASE_DEFENDER_INFO',
  INDICTMENT_CASE_CANCELLATION_NOTICE = 'INDICTMENT_CASE_CANCELLATION_NOTICE',
  INDICTMENT_CASE_CONCLUSION = 'INDICTMENT_CASE_CONCLUSION',
  INDICTMENT_CASE_SPOKESPERSON_INFO = 'INDICTMENT_CASE_SPOKESPERSON_INFO',
  // The value predates the name: it is what earlier robot log rows carry
  REQUEST_CASE_DEFENDANT = 'REQUEST_CASE_DEFENDER_INFO',
}

// The category the robot receives for an appeal summons (áfrýjunarstefna).
// The summons is a generated document, not a case file, so it has no case file
// category of its own.
export const APPEAL_SUMMONS_ROBOT_CATEGORY = 'APPEAL_SUMMONS'

// The category the robot receives for the service certificate
// (birtingarvottorð) of an appeal summons, also a generated document.
export const APPEAL_SUMMONS_SERVICE_CERTIFICATE_ROBOT_CATEGORY =
  'APPEAL_SUMMONS_SERVICE_CERTIFICATE'

export type AppealCaseRobotFileCategory =
  | CaseFileCategory
  | typeof APPEAL_SUMMONS_ROBOT_CATEGORY
  | typeof APPEAL_SUMMONS_SERVICE_CERTIFICATE_ROBOT_CATEGORY

// Who a statement deadline in a verdict appeal was granted to, as the robot
// reads it: the prosecution, a defendant or a civil claimant.
export type VerdictAppealStatementDeadlineGrantee =
  | 'Ákæruvaldið'
  | 'Ákærði'
  | 'Brotaþoli'

// What the robot is told about a statement deadline (greinargerðarfrestur)
// granted in a verdict appeal. The name and national id are the party's and
// are left out for the prosecution.
export interface VerdictAppealStatementDeadline {
  id: string
  grantedTo: VerdictAppealStatementDeadlineGrantee
  name?: string
  nationalId?: string
  grantedDate: Date
  deadline: Date
  extended: boolean
}

// The prosecution party of an appealed criminal case is always the public
// prosecutor's office (Ríkissaksóknari).
const VERDICT_APPEAL_PROSECUTION_TYPE = 'Ákæruvaldið'
// eslint-disable-next-line local-rules/disallow-kennitalas
const VERDICT_APPEAL_PROSECUTION_NATIONAL_ID = '5301750229'

// The defence party of an appealed criminal case is a defendant, and the
// defender who represents them before the court of appeals is a lawyer.
const VERDICT_APPEAL_DEFENDANT_TYPE = 'Ákærði'
const VERDICT_APPEAL_DEFENDER_TITLE = 'lögmaður'

const INDICTMENT_JUDGE_ASSIGNMENT_ROLES = [
  UserRole.DISTRICT_COURT_JUDGE,
  UserRole.COURT_OF_APPEALS_JUDGE,
]

@Injectable()
export class CourtService {
  private confidentintialClientApplication?: ConfidentialClientApplication

  constructor(
    private readonly courtClientService: CourtClientService,
    private readonly emailService: EmailService,
    private readonly eventService: EventService,
    private readonly caseRepositoryService: CaseRepositoryService,
    private readonly robotLogRepositoryService: RobotLogRepositoryService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(courtModuleConfig.KEY)
    private readonly config: ConfigType<typeof courtModuleConfig>,
  ) {
    if (config.useMicrosoftGraphApiForCourtRobot) {
      if (
        config.courtRobotClientId &&
        config.courtRobotTenantId &&
        config.courtRobotUser &&
        config.courtRobotClientSecret
      ) {
        this.confidentintialClientApplication =
          new ConfidentialClientApplication({
            auth: {
              clientId: config.courtRobotClientId,
              authority: `https://login.microsoftonline.com/${config.courtRobotTenantId}`,
              clientSecret: config.courtRobotClientSecret,
            },
          })
      } else {
        this.logger.error(
          'Missing required configuration for Microsoft Graph API',
        )
      }
    }
  }

  private mask(value: string): string {
    const valueIsFileName = value.split('.').pop() !== value
    const fileNameEnding = valueIsFileName ? value.split('.').pop() : ''
    const valueWithoutFileExtension = valueIsFileName
      ? value.replace(`.${fileNameEnding}`, '')
      : value

    // The first and last letter are always kept, so there is nothing left to
    // mask in shorter values
    if (valueWithoutFileExtension.length < 2) {
      return value
    }

    const firstLetterInValue = valueWithoutFileExtension[0]
    const mask = '*'.repeat(valueWithoutFileExtension.length - 2) // -2 to keep the first and last letter of the file name
    const lastLetterInValueWithoutFileExtension =
      valueWithoutFileExtension[valueWithoutFileExtension.length - 1]

    return `${firstLetterInValue}${mask}${lastLetterInValueWithoutFileExtension}${
      valueIsFileName ? `.${fileNameEnding}` : ''
    }`
  }

  // The court service rejects files that exceed its size limit and no amount of
  // retrying will change that, so the court is asked to upload the file by
  // hand.
  private async notifyCourtOfFileTooLarge(
    caseId: string,
    courtId: string,
    courtCaseNumber: string,
    fileName: string,
  ): Promise<void> {
    let theCase: Case | null = null

    try {
      theCase = await this.caseRepositoryService.findByIdWithJudgeAndRegistrar(
        caseId,
      )
    } catch (reason) {
      // The court is still worth notifying even when the judge and the
      // registrar cannot be looked up.
      this.logger.error(
        `Failed to look up case ${caseId} when notifying that a file was too large for the court service`,
        { reason },
      )
    }

    const recipients: { name: string; address: string }[] = []

    const courtEmail = this.config.courtsEmails[courtId]

    if (courtEmail) {
      recipients.push({ name: '', address: courtEmail })
    }

    if (theCase?.judge?.email) {
      recipients.push({
        name: theCase.judge.name,
        address: theCase.judge.email,
      })
    }

    if (theCase?.registrar?.email) {
      recipients.push({
        name: theCase.registrar.name,
        address: theCase.registrar.email,
      })
    }

    if (recipients.length === 0) {
      this.logger.error(
        `No email recipients are available for court ${courtId}, so it cannot be notified that a file was too large for the court service`,
      )

      return
    }

    const body = `Ekki tókst að hlaða upp skjali ${this.mask(
      fileName,
    )} í Auði vegna stærðartakmarkana. Vinsamlegast hlaðið skjali upp handvirkt í Auði.`

    const subject = `Ekki tókst að hlaða upp skjali í Auði í máli ${courtCaseNumber}`

    await Promise.all(
      recipients.map(async (recipient) => {
        try {
          await this.emailService.sendEmail({
            from: {
              name: this.config.fromName,
              address: this.config.fromEmail,
            },
            replyTo: {
              name: this.config.replyToName,
              address: this.config.replyToEmail,
            },
            to: [recipient],
            subject,
            text: body,
            html: body,
          })
        } catch (reason) {
          this.logger.error(
            `Failed to notify ${recipient.address} that a file was too large for the court service`,
            { reason },
          )
        }
      }),
    )
  }

  private validateCourtRobotEmailParams(
    courtName?: string,
    courtCaseNumber?: string,
  ): void {
    if (!courtName || !courtCaseNumber) {
      throw new Error('Missing court name or court case number')
    }
  }

  private getCourtSubtype(
    type: CaseType,
    isExtension: boolean,
    policeCaseNumbers: string[],
    indictmentSubtypes?: IndictmentSubtypeMap,
  ): string {
    let subtype: Subtype

    if (type === CaseType.INDICTMENT) {
      if (
        policeCaseNumbers.length === 0 ||
        !indictmentSubtypes ||
        !indictmentSubtypes[policeCaseNumbers[0]] ||
        indictmentSubtypes[policeCaseNumbers[0]].length === 0
      ) {
        throw 'Subtype is required for indictments'
      }
      // Use the first indictment subtype of the first police case number
      subtype = indictmentSubtypes[policeCaseNumbers[0]][0]
    } else {
      subtype = type
    }

    let courtSubtype = courtSubtypes[subtype]

    if (Array.isArray(courtSubtype)) {
      courtSubtype = courtSubtype[isExtension ? 1 : 0]
    }

    return courtSubtype
  }

  async createDocument(
    user: User,
    caseId: string,
    courtId = '',
    courtCaseNumber = '',
    caseFolder: CourtDocumentFolder,
    subject: string,
    fileName: string,
    fileType: string,
    content: Buffer,
  ): Promise<string> {
    const sanitizedFileName = sanitize(fileName)

    try {
      const streamId = await this.courtClientService.uploadStream(courtId, {
        value: content,
        options: { filename: sanitizedFileName, contentType: fileType },
      })

      return await this.courtClientService.createDocument(courtId, {
        caseNumber: courtCaseNumber,
        subject,
        fileName: sanitizedFileName,
        streamID: streamId,
        caseFolder,
      })
    } catch (reason) {
      if (reason instanceof ServiceUnavailableException) {
        // Act as if the document was created successfully
        return ''
      }

      if (reason instanceof PayloadTooLargeException) {
        await this.notifyCourtOfFileTooLarge(
          caseId,
          courtId,
          courtCaseNumber,
          sanitizedFileName,
        )
      } else {
        this.eventService.postErrorEvent(
          'Failed to create a document at court',
          {
            caseId,
            actor: user.name,
            institution: user.institution?.name,
            courtId,
            courtCaseNumber,
            subject: this.mask(subject),
            fileName: this.mask(sanitizedFileName),
            fileType,
            caseFolder,
          },
          reason,
        )
      }

      throw reason
    }
  }

  async createCourtRecord(
    user: User,
    caseId: string,
    courtId = '',
    courtCaseNumber = '',
    subject: string,
    fileName: string,
    fileType: string,
    content: Buffer,
  ): Promise<string> {
    try {
      const streamId = await this.courtClientService.uploadStream(courtId, {
        value: content,
        options: { filename: fileName, contentType: fileType },
      })

      return await this.courtClientService.createThingbok(courtId, {
        caseNumber: courtCaseNumber,
        subject,
        fileName,
        streamID: streamId,
      })
    } catch (reason) {
      if (reason instanceof ServiceUnavailableException) {
        // Act as if the document was created successfully
        return ''
      }

      if (reason instanceof PayloadTooLargeException) {
        await this.notifyCourtOfFileTooLarge(
          caseId,
          courtId,
          courtCaseNumber,
          fileName,
        )
      } else {
        this.eventService.postErrorEvent(
          'Failed to create a court record at court',
          {
            caseId,
            actor: user.name,
            institution: user.institution?.name,
            courtId,
            courtCaseNumber,
            subject: this.mask(subject),
            fileName: this.mask(fileName),
            fileType,
          },
          reason,
        )
      }

      throw reason
    }
  }

  async createCourtCase(
    user: User,
    caseId: string,
    courtId = '',
    type: CaseType,
    receivalDate: Date,
    policeCaseNumbers: string[],
    isExtension: boolean,
    indictmentSubtypes?: IndictmentSubtypeMap,
  ): Promise<string> {
    try {
      const courtSubtype = this.getCourtSubtype(
        type,
        isExtension,
        policeCaseNumbers,
        indictmentSubtypes,
      )

      const isIndictment = isIndictmentCase(type)
      const policeCaseNumber = policeCaseNumbers[0]
        ? policeCaseNumbers[0].replace(/-/g, '')
        : ''

      return await this.courtClientService.createCase(courtId, {
        caseType: isIndictment ? 'S - Ákærumál' : 'R - Rannsóknarmál',
        // TODO: send a list of subtypes when CourtService supports it
        subtype: courtSubtype as string,
        status: 'Skráð',
        receivalDate: formatISO(receivalDate, { representation: 'date' }),
        basedOn: isIndictment ? 'Sakamál' : 'Rannsóknarhagsmunir',
        // TODO: pass in all policeCaseNumbers when CourtService supports it
        sourceNumber: policeCaseNumber,
      })
    } catch (reason) {
      if (reason instanceof ServiceUnavailableException) {
        // Act as if the court case was created successfully
        return isIndictmentCase(type) ? 'S-9999/9999' : 'R-9999/9999'
      }

      this.eventService.postErrorEvent(
        'Failed to create a court case',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtId,
          type,
          policeCaseNumbers: policeCaseNumbers.join(', '),
          isExtension,
        },
        reason,
      )

      throw reason
    }
  }

  async createEmail(
    user: UserDescriptor | undefined,
    caseId: string,
    courtId: string,
    courtCaseNumber: string,
    subject: string,
    body: string,
    recipients: string,
    fromEmail: string,
    fromName: string,
  ): Promise<string> {
    return this.courtClientService
      .createEmail(courtId, {
        caseNumber: courtCaseNumber,
        subject,
        body,
        recipients,
        fromEmail,
        fromName,
      })
      .catch((reason) => {
        if (reason instanceof ServiceUnavailableException) {
          // Act as if the email was created successfully
          return ''
        }

        this.eventService.postErrorEvent(
          'Failed to create an email at court',
          {
            caseId,
            actor: user?.name,
            institution: user?.institution?.name,
            courtId,
            courtCaseNumber,
            subject: this.mask(subject),
          },
          reason,
        )

        throw reason
      })
  }

  async updateCaseWithProsecutor(
    user: User,
    caseId: string,
    courtId: string,
    courtCaseNumber: string,
    prosecutorNationalId: string,
    prosecutorsOfficeNationalId: string,
  ): Promise<string> {
    return this.courtClientService
      .updateCaseWithProsecutor(courtId, {
        userIdNumber: user.nationalId,
        caseId: courtCaseNumber,
        prosecutor: {
          companyIdNumber: prosecutorsOfficeNationalId,
          prosecutorIdNumber: prosecutorNationalId,
        },
      })
      .catch((reason) => {
        if (reason instanceof ServiceUnavailableException) {
          // Act as if the case was updated successfully
          return ''
        }

        // Temporarily limiting noise in the error channel.
        // Commenting out rather than deleting so we can easily revert
        // this change if we want to see the full error in Slack again.
        this.eventService.postErrorEvent(
          'Failed to update court case with prosecutor',
          {
            caseId,
            // actor: user.name,
            // institution: user.institution?.name,
            // courtId,
            // courtCaseNumber,
            // prosecutorNationalId,
            // prosecutorsOfficeNationalId,
          },
          // reason,
        )

        throw reason
      })
  }

  async updateCaseWithConclusion(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    isCorrection?: boolean,
    decision?: CaseDecision,
    rulingDate?: Date,
    validToDate?: Date,
    isolationToDate?: Date,
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - lyktir`
      const content = JSON.stringify({
        isCorrection,
        courtCaseNumber,
        decision,
        rulingDate,
        validToDate,
        isolationToDate,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.CASE_CONCLUSION,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update court case with conclusion',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          isCorrection,
          courtName,
          courtCaseNumber,
          decision,
          rulingDate,
          validToDate,
          isolationToDate,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithIndictmentInfo(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    receivedByCourtDate?: Date,
    indictmentDate?: Date,
    policeCaseNumber?: string,
    subtypes?: string[],
    defendants?: { name?: string; nationalId?: string }[],
    prosecutor?: { name?: string; nationalId?: string; email?: string },
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - upplýsingar`

      policeCaseNumber = policeCaseNumber?.replace(/-/g, '')

      const content = JSON.stringify({
        receivedByCourtDate,
        indictmentDate,
        policeCaseNumber,
        subtypes,
        defendants,
        prosecutor,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.NEW_INDICTMENT_INFO,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with indictment info',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtCaseNumber,
          receivedByCourtDate,
          indictmentDate,
          policeCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithDefenderInfo(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    defendantNationalId?: string,
    defenderName?: string,
    defenderEmail?: string,
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - verjandi varnaraðila`
      const content = JSON.stringify({
        nationalId: defendantNationalId,
        defenderName,
        defenderEmail,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.INDICTMENT_CASE_DEFENDER_INFO,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with defender info',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithSpokespersonInfo(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    civilClaimantNationalId?: string,
    civilClaimantName?: string,
    spokespersonNationalId?: string,
    spokespersonName?: string,
    spokespersonIsLawyer?: boolean,
  ): Promise<unknown> {
    try {
      this.validateCourtRobotEmailParams(courtName, courtCaseNumber)

      const subjectSuffix = spokespersonNationalId
        ? spokespersonIsLawyer
          ? 'lögmaður brotaþola'
          : 'réttargæslumaður brotaþola'
        : 'brotaþoli'
      const subject = `${courtName} - ${courtCaseNumber} - ${subjectSuffix}`
      const content = JSON.stringify({
        civilClaimantNationalId,
        civilClaimantName,
        spokespersonNationalId,
        spokespersonName,
        spokespersonIsLawyer,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.INDICTMENT_CASE_SPOKESPERSON_INFO,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with spokesperson info',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateRequestCaseWithDefendant(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    defendantNationalId?: string,
    defenderName?: string,
    defenderEmail?: string,
  ): Promise<unknown> {
    try {
      this.validateCourtRobotEmailParams(courtName, courtCaseNumber)

      const subject = `${courtName} - ${courtCaseNumber} - verjandi varnaraðila`
      const content = JSON.stringify({
        nationalId: defendantNationalId,
        defenderName,
        defenderEmail,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.REQUEST_CASE_DEFENDANT,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update request case with defendant',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async hasPriorIndictmentJudgeAssignment(caseId: string): Promise<boolean> {
    return await this.robotLogRepositoryService.existsForCaseTypeAndElements(
      caseId,
      RobotEmailType.INDICTMENT_CASE_ASSIGNED_ROLES,
      INDICTMENT_JUDGE_ASSIGNMENT_ROLES,
    )
  }

  async updateIndictmentCaseWithAssignedRoles(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    assignedRole?: { name?: string; role?: UserRole },
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - úthlutun`
      const content = JSON.stringify(assignedRole)

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.INDICTMENT_CASE_ASSIGNED_ROLES,
        caseId,
        assignedRole?.role,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with assigned roles',
        {
          caseId,
          actor: user.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithArraignmentDate(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    arraignmentDate?: Date,
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - þingfesting`
      const content = JSON.stringify({ arraignmentDate })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.INDICTMENT_CASE_ARRAIGNMENT_DATE,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with arraignment date',
        {
          caseId,
          actor: user.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithCancellationNotice(
    user: User,
    caseId: string,
    courtName?: string,
    courtCaseNumber?: string,
    noticeSubject?: string,
    noticeText?: string,
  ): Promise<unknown> {
    try {
      const subject = `${courtName} - ${courtCaseNumber} - afturköllun`
      const content = JSON.stringify({
        subject: noticeSubject,
        text: noticeText,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.INDICTMENT_CASE_CANCELLATION_NOTICE,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with cancellation notice',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtCaseNumber,
        },
        error,
      )

      throw error
    }
  }

  async updateIndictmentCaseWithConclusion(
    user: User,
    caseId: string,
    courtName: string,
    courtCaseNumber: string,
    content: Record<string, unknown>,
    elementId?: string,
  ): Promise<unknown> {
    try {
      this.validateCourtRobotEmailParams(courtName, courtCaseNumber)

      const subject = `${courtName} - ${courtCaseNumber} - lyktir`

      return await this.sendToRobot(
        subject,
        JSON.stringify(content),
        RobotEmailType.INDICTMENT_CASE_CONCLUSION,
        caseId,
        elementId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update indictment case with conclusion',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          courtName,
          courtCaseNumber,
          content: JSON.stringify(content),
        },
        error,
      )

      throw error
    }
  }

  async updateAppealCaseWithReceivedDate(
    user: User,
    caseId: string,
    appealCaseNumber?: string,
    appealReceivedByCourtDate?: Date,
  ): Promise<unknown> {
    try {
      const subject = `Landsréttur - ${appealCaseNumber} - móttaka`
      const content = JSON.stringify({ appealReceivedByCourtDate })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.APPEAL_CASE_RECEIVED_DATE,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update appeal case with received date',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseNumber,
          appealReceivedByCourtDate,
        },
        error,
      )

      throw error
    }
  }

  // A verdict appeal (áfrýjun) is told apart from a ruling appeal (kæra) in
  // the subject of the aðilar, lyktir and skjal mails, so the robot can update
  // the right kind of case at the court of appeals.
  private getAppealSubject(
    appealType: AppealCaseType,
    appealCaseNumber: string | undefined,
    kind: string,
  ): string {
    return appealType === AppealCaseType.VERDICT
      ? `Landsréttur - áfrýjun - ${appealCaseNumber} - ${kind}`
      : `Landsréttur - ${appealCaseNumber} - ${kind}`
  }

  async updateAppealCaseWithAssignedRoles(
    user: User,
    caseId: string,
    appealType: AppealCaseType,
    appealCaseNumber: string | undefined,
    appealAssistantNationalId: string | undefined,
    appealAssistantName: string | undefined,
    // Presiding judge first; numbered appealJudgeN* keys for the robot.
    appealJudges: { nationalId?: string; name?: string }[],
  ): Promise<unknown> {
    const judgeFields = Object.fromEntries(
      appealJudges.flatMap((judge, index) => [
        [`appealJudge${index + 1}NationalId`, judge.nationalId],
        [`appealJudge${index + 1}Name`, judge.name],
      ]),
    )

    try {
      const subject = this.getAppealSubject(
        appealType,
        appealCaseNumber,
        'aðilar',
      )
      const content = JSON.stringify({
        appealAssistantNationalId,
        appealAssistantName,
        ...judgeFields,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.APPEAL_CASE_ASSIGNED_ROLES,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update appeal case with assigned roles',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealType,
          appealCaseNumber,
          appealAssistantNationalId,
          appealAssistantName,
          ...judgeFields,
        },
        error,
      )

      throw error
    }
  }

  async updateAppealCaseWithConclusion(
    user: User,
    caseId: string,
    appealCaseId: string,
    appealType: AppealCaseType,
    appealCaseNumber?: string,
    isCorrection?: boolean,
    appealRulingDecision?: AppealCaseRulingDecision,
    appealRulingDate?: Date,
  ): Promise<unknown> {
    try {
      const isVerdictAppeal = appealType === AppealCaseType.VERDICT
      const subject = this.getAppealSubject(
        appealType,
        appealCaseNumber,
        'lyktir',
      )
      // The conclusion of a verdict appeal also names the appeal case number
      // in its content, and is logged with a robot email type of its own and
      // the appeal it is about.
      const content = isVerdictAppeal
        ? JSON.stringify({
            isCorrection,
            appealCaseNumber,
            appealRulingDecision,
            appealRulingDate,
          })
        : JSON.stringify({
            isCorrection,
            appealRulingDecision,
            appealRulingDate,
          })

      return await this.sendToRobot(
        subject,
        content,
        isVerdictAppeal
          ? RobotEmailType.VERDICT_APPEAL_CONCLUSION
          : RobotEmailType.APPEAL_CASE_CONCLUSION,
        caseId,
        isVerdictAppeal ? appealCaseId : undefined,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update appeal case with conclusion',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealType,
          appealCaseNumber,
          isCorrection,
          appealRulingDecision,
          appealRulingDate,
        },
        error,
      )

      throw error
    }
  }

  // The email with a document of a verdict appeal is also logged with a robot
  // email type of its own.
  async updateAppealCaseWithFile(
    user: User | undefined,
    caseId: string,
    fileId: string,
    appealType: AppealCaseType,
    appealCaseNumber?: string,
    category?: AppealCaseRobotFileCategory,
    name?: string,
    url?: string,
    dateSent?: Date,
  ): Promise<unknown> {
    try {
      const isVerdictAppeal = appealType === AppealCaseType.VERDICT
      const subject = this.getAppealSubject(
        appealType,
        appealCaseNumber,
        'skjal',
      )
      const content = JSON.stringify({
        category,
        name,
        dateSent,
        url: url && Base64.encode(url),
      })

      return await this.sendToRobot(
        subject,
        content,
        isVerdictAppeal
          ? RobotEmailType.VERDICT_APPEAL_CASE_FILE
          : RobotEmailType.APPEAL_CASE_FILE,
        caseId,
        fileId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update appeal case with file',
        {
          caseId,
          actor: user?.name,
          institution: user?.institution?.name,
          appealType,
          appealCaseNumber,
          category,
          name,
          url,
          dateSent,
        },
        error,
      )

      throw error
    }
  }

  // A victim (brotaþoli) in a verdict appeal is described to the court of
  // appeals robot together with the lawyer the court of appeals confirmed for
  // them. Values the database stores as null are left out of the email, the
  // same as values that are missing.
  async updateVerdictAppealCaseWithCivilClaimantSpokesperson(
    user: User,
    caseId: string,
    appealCaseNumber: string,
    civilClaimant: { id: string; nationalId?: string; name?: string },
    spokesperson: {
      nationalId?: string
      name?: string
      isLawyer?: boolean
      practice?: string
      phoneNumber?: string
      email?: string
    },
  ): Promise<unknown> {
    const lawyerTitle = spokesperson.isLawyer ? 'lögmaður' : 'réttargæslumaður'

    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - ${lawyerTitle} brotaþola`
      const content = JSON.stringify({
        type: 'Brotaþoli',
        nationalId: civilClaimant.nationalId ?? undefined,
        name: civilClaimant.name ?? undefined,
        lawyerNationalId: spokesperson.nationalId ?? undefined,
        lawyerName: spokesperson.name ?? undefined,
        lawyerTitle,
        lawyerPractice: spokesperson.practice ?? undefined,
        lawyerPhoneNumber: spokesperson.phoneNumber ?? undefined,
        lawyerEmail: spokesperson.email ?? undefined,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_CIVIL_CLAIMANT_SPOKESPERSON,
        caseId,
        civilClaimant.id,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with civil claimant spokesperson',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseNumber,
          civilClaimantId: civilClaimant.id,
          lawyerName: spokesperson.name,
        },
        error,
      )

      throw error
    }
  }

  async updateVerdictAppealCaseWithDistrictCourtInfo(
    user: User,
    caseId: string,
    appealCaseId: string,
    appealCaseNumber: string | undefined,
    districtCourtInfo: {
      districtCourtName?: string
      districtCourtJudgeName?: string
      districtCourtJudgeEmail?: string
      districtCourtCaseNumber?: string
      districtCourtRulingDate?: Date
    },
  ): Promise<unknown> {
    const {
      districtCourtName,
      districtCourtJudgeName,
      districtCourtJudgeEmail,
      districtCourtCaseNumber,
      districtCourtRulingDate,
    } = districtCourtInfo

    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - upplýsingar`
      const content = JSON.stringify({
        districtCourtName,
        districtCourtJudgeName,
        districtCourtJudgeEmail,
        districtCourtCaseNumber,
        districtCourtRulingDate,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_CASE_DISTRICT_COURT_INFO,
        caseId,
        appealCaseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with district court info',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseId,
          appealCaseNumber,
          districtCourtName,
          districtCourtJudgeName,
          districtCourtJudgeEmail,
          districtCourtCaseNumber,
          districtCourtRulingDate,
        },
        error,
      )

      throw error
    }
  }

  async updateVerdictAppealCaseWithAppealSummonsIssuedDate(
    user: User,
    caseId: string,
    appealCaseId: string,
    appealCaseNumber: string | undefined,
    appealSummonsIssuedDate: Date,
  ): Promise<unknown> {
    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - dagsetning`
      const content = JSON.stringify({ appealSummonsIssuedDate })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_CASE_APPEAL_SUMMONS_ISSUED_DATE,
        caseId,
        appealCaseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with appeal summons issued date',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseId,
          appealCaseNumber,
          appealSummonsIssuedDate,
        },
        error,
      )

      throw error
    }
  }

  async updateVerdictAppealCaseWithProsecution(
    user: User,
    caseId: string,
    appealCaseNumber: string | undefined,
    prosecutor:
      | {
          nationalId?: string
          name?: string
          title?: string
          institutionName?: string
          mobileNumber?: string
          email?: string
        }
      | undefined,
    prosecutionAppealed: boolean,
  ): Promise<unknown> {
    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - ákæruvald`
      const content = JSON.stringify({
        type: VERDICT_APPEAL_PROSECUTION_TYPE,
        nationalId: VERDICT_APPEAL_PROSECUTION_NATIONAL_ID,
        name: PUBLIC_PROSECUTORS_OFFICE_NAME,
        prosecutorNationalId: prosecutor?.nationalId,
        prosecutorName: prosecutor?.name,
        prosecutorTitle: prosecutor?.title,
        prosecutorInstitution: prosecutor?.institutionName,
        prosecutorPhoneNumber: prosecutor?.mobileNumber,
        prosecutorEmail: prosecutor?.email,
        prosecutionAppealed,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_PROSECUTION,
        caseId,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with prosecution',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseNumber,
          prosecutionAppealed,
        },
        error,
      )

      throw error
    }
  }

  async updateVerdictAppealCaseWithDefendant(
    user: User | undefined,
    caseId: string,
    appealCaseNumber: string | undefined,
    defendant: {
      id: string
      nationalId?: string
      name?: string
    },
    defender:
      | {
          nationalId?: string
          name?: string
          practice?: string
          phoneNumber?: string
          email?: string
        }
      | undefined,
    defendantAppealed: boolean,
  ): Promise<unknown> {
    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - verjandi varnaraðila`
      const content = JSON.stringify({
        type: VERDICT_APPEAL_DEFENDANT_TYPE,
        nationalId: defendant.nationalId,
        name: defendant.name,
        defenderNationalId: defender?.nationalId,
        defenderName: defender?.name,
        defenderTitle: defender ? VERDICT_APPEAL_DEFENDER_TITLE : undefined,
        defenderPractice: defender?.practice,
        defenderPhoneNumber: defender?.phoneNumber,
        defenderEmail: defender?.email,
        defendantAppealed,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_DEFENDANT,
        caseId,
        defendant.id,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with defendant',
        {
          caseId,
          actor: user?.name,
          institution: user?.institution?.name,
          appealCaseNumber,
          defendantId: defendant.id,
          defendantAppealed,
        },
        error,
      )

      throw error
    }
  }

  // Each grant of a statement deadline is a mail of its own, logged against the
  // deadline row, so an extension is a new mail about the same deadline.
  async updateVerdictAppealCaseWithStatementDeadline(
    user: User,
    caseId: string,
    appealCaseNumber: string,
    statementDeadline: VerdictAppealStatementDeadline,
  ): Promise<unknown> {
    try {
      const subject = `Landsréttur - áfrýjun - ${appealCaseNumber} - greinargerðarfrestur`
      const content = JSON.stringify({
        id: statementDeadline.id,
        type: 'Frestur til að skila greinargerð',
        grantedTo: statementDeadline.grantedTo,
        name: statementDeadline.name,
        nationalId: statementDeadline.nationalId,
        grantedDate: statementDeadline.grantedDate,
        deadline: statementDeadline.deadline,
        extended: statementDeadline.extended,
      })

      return await this.sendToRobot(
        subject,
        content,
        RobotEmailType.VERDICT_APPEAL_STATEMENT_DEADLINE,
        caseId,
        statementDeadline.id,
      )
    } catch (error) {
      this.eventService.postErrorEvent(
        'Failed to update verdict appeal case with statement deadline',
        {
          caseId,
          actor: user.name,
          institution: user.institution?.name,
          appealCaseNumber,
          statementDeadlineId: statementDeadline.id,
          grantedTo: statementDeadline.grantedTo,
          grantedDate: statementDeadline.grantedDate,
          deadline: statementDeadline.deadline,
          extended: statementDeadline.extended,
        },
        error,
      )

      throw error
    }
  }

  private async sendToRobot(
    subject: string,
    content: string,
    type: RobotEmailType,
    caseId: string,
    elementId?: string,
  ) {
    const { id: logId, seqNumber } =
      await this.robotLogRepositoryService.create({ type, caseId, elementId })
    const subjectWithNumber = `${subject} - ${seqNumber}`

    if (this.config.useMicrosoftGraphApiForCourtRobot) {
      if (!this.confidentintialClientApplication) {
        throw new ServiceUnavailableException(
          'Microsoft Graph API not configured',
        )
      }

      const tokenResponse =
        await this.confidentintialClientApplication.acquireTokenByClientCredential(
          { scopes: ['https://graph.microsoft.com/.default'] },
        )

      if (!tokenResponse?.accessToken) {
        throw new Error('Failed to acquire token')
      }

      const sendMailResponse = await fetch(
        `https://graph.microsoft.com/v1.0/users/${this.config.courtRobotUser}/sendMail`,
        {
          method: 'POST',
          body: JSON.stringify({
            message: {
              toRecipients: [
                {
                  emailAddress: {
                    address: this.config.courtRobotEmail,
                    name: this.config.courtRobotName,
                  },
                },
              ],
              subject: subjectWithNumber,
              body: {
                contentType: 'Text',
                content,
              },
            },
          }),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenResponse.accessToken}`,
          },
        },
      )

      // fetch resolves for error statuses, so the robot log would otherwise be
      // marked delivered for a mail the Graph API rejected
      if (!sendMailResponse.ok) {
        throw new Error(
          `Failed to send robot email through the Microsoft Graph API: ${sendMailResponse.status} ${sendMailResponse.statusText}`,
        )
      }
    } else {
      await this.emailService.sendEmail({
        from: {
          name: this.config.fromName,
          address: this.config.fromEmail,
        },
        replyTo: {
          name: this.config.replyToName,
          address: this.config.replyToEmail,
        },
        to: [
          {
            name: this.config.courtRobotName,
            address: this.config.courtRobotEmail,
          },
        ],
        subject: subjectWithNumber,
        text: content,
      })
    }

    await this.robotLogRepositoryService.markDelivered(logId)
  }
}

type BuildIndictmentConclusionContentInput = {
  isCorrection?: boolean
  courtCaseNumber: string
  indictmentRulingDecision?: CaseIndictmentRulingDecision
  rulingDate: Date | string
  wasAssignedToJudge?: boolean
  judgeNationalId?: string
  mergeCaseNumber?: string
  defendantNationalId?: string
  splitCaseNumber?: string
}

export const buildIndictmentConclusionContent = ({
  isCorrection = false,
  courtCaseNumber,
  indictmentRulingDecision,
  rulingDate,
  wasAssignedToJudge,
  judgeNationalId,
  mergeCaseNumber,
  defendantNationalId,
  splitCaseNumber,
}: BuildIndictmentConclusionContentInput): Record<string, unknown> => {
  const payload: Record<string, unknown> = {
    isCorrection,
    courtCaseNumber,
    rulingDate:
      rulingDate instanceof Date ? rulingDate.toISOString() : rulingDate,
  }

  if (splitCaseNumber !== undefined) {
    payload.indictmentRulingDecision = 'SPLIT'
    payload.splitCaseNumber = splitCaseNumber
  } else if (indictmentRulingDecision) {
    payload.indictmentRulingDecision = indictmentRulingDecision

    if (indictmentRulingDecision === CaseIndictmentRulingDecision.WITHDRAWAL) {
      payload.wasAssignedToJudge = Boolean(wasAssignedToJudge)
      if (judgeNationalId) {
        payload.judgeNationalId = judgeNationalId
      }
    }

    if (
      indictmentRulingDecision === CaseIndictmentRulingDecision.MERGE &&
      mergeCaseNumber
    ) {
      // TODO(Evolv): Confirm merge payload with Auði
      payload.mergeCaseNumber = mergeCaseNumber
    }
  }

  if (defendantNationalId) {
    // TODO(Evolv): Confirm per-defendant payload with Auði
    payload.defendantNationalId = defendantNationalId
  }

  return payload
}
