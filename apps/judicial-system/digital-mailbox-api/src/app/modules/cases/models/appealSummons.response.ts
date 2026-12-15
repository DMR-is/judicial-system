import { IsEnum } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import {
  formatDate,
  normalizeAndFormatNationalId,
} from '@judicial/judicial-system/formatters'
import {
  DefenderChoice,
  isSuccessfulVerdictServiceStatus,
  PUBLIC_PROSECUTORS_OFFICE_NAME,
} from '@judicial/judicial-system/types'

import { InternalCaseResponse } from './internal/internalCase.response'
import { Groups } from './shared/groups.model'
import { latestMailboxAppealSummonsService } from './utils/latestMailboxAppealSummonsService'
import { getTranslations } from './utils/translations.strings'

enum AlertMessageType {
  ERROR = 'error',
  INFO = 'info',
  SUCCESS = 'success',
  WARNING = 'warning',
  DEFAULT = 'default',
}

export enum AppealSummonsCounselType {
  DEFENDER = 'DEFENDER',
  SPOKESPERSON = 'SPOKESPERSON',
}

export enum AppealSummonsRecipientRole {
  DEFENDANT = 'DEFENDANT',
  CIVIL_CLAIMANT = 'CIVIL_CLAIMANT',
}

class CounselInfo {
  // Optional so a confirmed recipient with no derived CHOOSE/WAIVE still
  // exposes canEdit=false and locks PATCH.
  @IsEnum(DefenderChoice)
  @ApiProperty({ enum: DefenderChoice, required: false })
  defenderChoice?: DefenderChoice

  @ApiProperty({ type: () => String })
  defenderName?: string

  @ApiProperty({ type: () => Boolean })
  canEdit?: boolean

  @ApiProperty({ type: () => String })
  courtContactInfo?: string
}

class AlertMessage {
  @IsEnum(AlertMessageType)
  @ApiProperty({ enum: AlertMessageType })
  type?: AlertMessageType

  @ApiProperty({ type: () => String })
  message?: string
}

class AppealSummonsData {
  @ApiProperty({ type: () => String })
  title!: string

  @ApiProperty({ type: String })
  appealSummonsInfoText!: string

  @ApiProperty({ type: String })
  subtitle?: string

  @ApiProperty({ type: () => [Groups] })
  groups!: Groups[]

  @ApiProperty({ type: () => [AlertMessage] })
  alerts?: AlertMessage[]

  @ApiProperty({ type: Boolean })
  hasBeenServed?: boolean

  @ApiProperty({ type: Boolean })
  hasChosenCounsel?: boolean

  @IsEnum(AppealSummonsCounselType)
  @ApiProperty({ enum: AppealSummonsCounselType })
  counselType!: AppealSummonsCounselType

  @IsEnum(AppealSummonsRecipientRole)
  @ApiProperty({ enum: AppealSummonsRecipientRole })
  recipientRole!: AppealSummonsRecipientRole
}

export class AppealSummonsResponse {
  @ApiProperty({ type: () => String })
  caseId!: string

  @ApiProperty({ type: () => AppealSummonsData })
  data!: AppealSummonsData

  @ApiProperty({ type: () => CounselInfo })
  counselInfo?: CounselInfo

  static fromInternalCaseResponse(
    internalCase: InternalCaseResponse,
    nationalId: string,
    lang?: string,
  ): AppealSummonsResponse | null {
    const asDefendant = AppealSummonsResponse.fromDefendant(
      internalCase,
      nationalId,
      lang,
    )
    if (asDefendant) {
      return asDefendant
    }

    return AppealSummonsResponse.fromCivilClaimant(
      internalCase,
      nationalId,
      lang,
    )
  }

  private static fromDefendant(
    internalCase: InternalCaseResponse,
    nationalId: string,
    lang?: string,
  ): AppealSummonsResponse | null {
    const t = getTranslations(lang)
    const nationalIds = normalizeAndFormatNationalId(nationalId)

    const defendant = (internalCase.defendants ?? []).find(
      (item) => item.nationalId && nationalIds.includes(item.nationalId),
    )

    if (!defendant?.id) {
      return null
    }

    const service = latestMailboxAppealSummonsService(
      internalCase,
      (item) => item.defendantId === defendant.id,
    )
    if (!service) {
      return null
    }

    // Citizen wish (requested*) is what mailbox edits; court-settled
    // appealDefender* / waive still lock once confirmed.
    const waivedRight =
      defendant.requestedAppealDefenderChoice === DefenderChoice.WAIVE
    const hasCounsel =
      defendant.requestedAppealDefenderChoice === DefenderChoice.CHOOSE &&
      Boolean(defendant.requestedAppealDefenderNationalId)
    const canEdit =
      !defendant.isAppealDefenderConfirmed && !waivedRight && !hasCounsel

    return AppealSummonsResponse.buildResponse({
      internalCase,
      service,
      recipientName: defendant.name,
      recipientLabel: t.accused,
      counselType: AppealSummonsCounselType.DEFENDER,
      recipientRole: AppealSummonsRecipientRole.DEFENDANT,
      waivedRight,
      hasCounsel,
      canEdit,
      counselName: defendant.requestedAppealDefenderName,
      infoText: t.appealSummonsInfoText,
      courtContactInfo: t.courtContactInfo,
      lang,
    })
  }

  private static fromCivilClaimant(
    internalCase: InternalCaseResponse,
    nationalId: string,
    lang?: string,
  ): AppealSummonsResponse | null {
    const t = getTranslations(lang)
    const nationalIds = normalizeAndFormatNationalId(nationalId)

    const civilClaimant = (internalCase.civilClaimants ?? []).find(
      (item) => item.nationalId && nationalIds.includes(item.nationalId),
    )

    if (!civilClaimant?.id) {
      return null
    }

    const service = latestMailboxAppealSummonsService(
      internalCase,
      (item) => item.civilClaimantId === civilClaimant.id,
    )
    if (!service) {
      return null
    }

    // No dedicated waive column yet: waiving clears hasAppealSpokesperson and
    // spokesperson identity fields.
    const hasCounsel = Boolean(
      civilClaimant.hasAppealSpokesperson &&
        civilClaimant.appealSpokespersonNationalId,
    )
    const waivedRight =
      civilClaimant.hasAppealSpokesperson === false &&
      !civilClaimant.appealSpokespersonNationalId
    const canEdit =
      !civilClaimant.isAppealSpokespersonConfirmed &&
      !waivedRight &&
      !hasCounsel

    return AppealSummonsResponse.buildResponse({
      internalCase,
      service,
      recipientName: civilClaimant.name,
      recipientLabel: t.civilClaimant,
      counselType: AppealSummonsCounselType.SPOKESPERSON,
      recipientRole: AppealSummonsRecipientRole.CIVIL_CLAIMANT,
      waivedRight,
      hasCounsel,
      canEdit,
      counselName: civilClaimant.appealSpokespersonName,
      infoText: t.appealSummonsSpokespersonInfoText,
      courtContactInfo: t.courtContactInfoSpokesperson,
      lang,
    })
  }

  private static buildResponse({
    internalCase,
    service,
    recipientName,
    recipientLabel,
    counselType,
    recipientRole,
    waivedRight,
    hasCounsel,
    canEdit,
    counselName,
    infoText,
    courtContactInfo,
    lang,
  }: {
    internalCase: InternalCaseResponse
    service: {
      sentToServiceDate: Date
      serviceStatus?: Parameters<typeof isSuccessfulVerdictServiceStatus>[0]
    }
    recipientName?: string
    recipientLabel: string
    counselType: AppealSummonsCounselType
    recipientRole: AppealSummonsRecipientRole
    waivedRight: boolean
    hasCounsel: boolean
    canEdit: boolean
    counselName?: string
    infoText: string
    courtContactInfo: string
    lang?: string
  }): AppealSummonsResponse {
    const t = getTranslations(lang)
    const hasBeenServed = isSuccessfulVerdictServiceStatus(
      service.serviceStatus,
    )
    const hasChosenCounsel = waivedRight || hasCounsel
    const defenderChoice = waivedRight
      ? DefenderChoice.WAIVE
      : hasCounsel
      ? DefenderChoice.CHOOSE
      : undefined

    const courtName = internalCase.court?.name ?? t.notAvailable
    // Until the Court of Appeals assigns its own case number, the summons is
    // identified by the district court case number.
    const caseNumber =
      internalCase.verdictAppealCase?.appealCaseNumber ||
      internalCase.courtCaseNumber ||
      t.notAvailable
    const courtNameAndAddress = internalCase.court?.address
      ? `${courtName}, ${internalCase.court.address}`
      : courtName
    // The appeal is argued by the public prosecutor's office, not by the
    // district prosecutor: the prosecutor assigned to the appeal and, until
    // one is, the reviewer who handled the indictment. The office is known
    // even before either is set, so only the prosecutor can be missing.
    const appealProsecutor =
      internalCase.appealProsecutor ?? internalCase.indictmentReviewer

    return {
      caseId: internalCase.id,
      data: {
        title: t.appealSummons,
        appealSummonsInfoText: infoText,
        subtitle: courtNameAndAddress,
        hasBeenServed,
        hasChosenCounsel,
        counselType,
        recipientRole,
        alerts: [
          ...(hasBeenServed
            ? [
                {
                  type: AlertMessageType.SUCCESS,
                  message: t.appealSummonsServed,
                },
              ]
            : []),
        ],
        groups: [
          {
            label: `${t.caseNumber} ${caseNumber}`,
            items: [
              [t.date, formatDate(service.sentToServiceDate, 'PP')],
              [
                t.institution,
                appealProsecutor?.institution?.name ??
                  PUBLIC_PROSECUTORS_OFFICE_NAME,
              ],
              [t.prosecutor, appealProsecutor?.name],
              [recipientLabel, recipientName],
            ].map((item) => ({
              label: item[0] ?? '',
              value: item[1] ?? t.notAvailable,
            })),
          },
        ],
      },
      // Always emit counselInfo so PATCH can see canEdit=false even when no
      // CHOOSE/WAIVE choice has been stored yet (e.g. court-confirmed blank).
      counselInfo: {
        defenderChoice,
        defenderName: !waivedRight && hasCounsel ? counselName : undefined,
        canEdit,
        courtContactInfo: canEdit ? undefined : courtContactInfo,
      },
    }
  }
}
