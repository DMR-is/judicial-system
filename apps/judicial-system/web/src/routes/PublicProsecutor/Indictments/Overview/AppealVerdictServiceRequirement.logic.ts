import { TIME_FORMAT } from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'
import type { Lawyer } from '@judicial/judicial-system/types'
import {
  isStandingVerdictAppellant,
  isSuccessfulVerdictServiceStatus,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  findLawyer,
  getServedBannerText,
  getSettledAppealDefenderNationalId,
} from '@judicial/judicial-system-web/src/components/ServiceStatusBanner/ServiceStatusBanner.logic'
import type {
  AppealVerdict,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  ServiceRequirement,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'

// One Landsréttur verdict row per defendant.
export const getAppealVerdict = (
  defendant: Pick<Defendant, 'appealVerdicts'>,
): AppealVerdict | undefined => defendant.appealVerdicts?.[0]

export const isAppealVerdictDecisionVisible = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
): boolean =>
  workingCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED

// Only defendants with a standing verdict appeal take part in the Landsréttur
// verdict. The backend decides with the same function, so both agree on a
// defendant whose appeal and withdrawal carry the same timestamp.
export const getAppealVerdictDefendants = (
  workingCase: Pick<WorkingCase, 'defendants' | 'verdictAppealCase'>,
): Defendant[] =>
  (workingCase.defendants ?? []).filter((defendant) =>
    isStandingVerdictAppellant(
      workingCase.verdictAppealCase?.appealEventLogs,
      defendant.id,
    ),
  )

// A decision is complete when the verdict is either served or not required, or
// when the defendant was present and has taken a stand on the appeal.
export const isAppealVerdictDecided = (defendant: Defendant): boolean => {
  const appealVerdict = getAppealVerdict(defendant)

  switch (appealVerdict?.serviceRequirement) {
    case ServiceRequirement.REQUIRED:
    case ServiceRequirement.NOT_REQUIRED:
      return true
    case ServiceRequirement.NOT_APPLICABLE:
      return Boolean(appealVerdict.appealDecision)
    default:
      return false
  }
}

export const areAllAppealVerdictsDecided = (defendants: Defendant[]): boolean =>
  defendants.length > 0 && defendants.every(isAppealVerdictDecided)

// Once the police hold the document the row can no longer be changed.
export const isAppealVerdictWithPolice = (defendant: Defendant): boolean =>
  Boolean(getAppealVerdict(defendant)?.externalPoliceDocumentId)

// Defendants whose verdict should be handed to the police: REQUIRED rows that
// have not been stamped as sent yet. Rows that only lack a police document id
// after a successful send must not be re-queued on re-confirm.
export const getAppealVerdictDefendantIdsToServe = (
  defendants: Defendant[],
): string[] =>
  defendants
    .filter((defendant) => {
      const appealVerdict = getAppealVerdict(defendant)

      return (
        appealVerdict?.serviceRequirement === ServiceRequirement.REQUIRED &&
        !appealVerdict.sentToServiceDate &&
        !appealVerdict.externalPoliceDocumentId
      )
    })
    .map((defendant) => defendant.id)

// Staff confirmation is stored on every standing appellant's row so a reload
// keeps the section locked without relying on browser state.
export const hasAppealVerdictServiceDecisionBeenConfirmed = (
  defendants: Defendant[],
): boolean =>
  defendants.length > 0 &&
  defendants.every((defendant) =>
    Boolean(getAppealVerdict(defendant)?.serviceDecisionConfirmedDate),
  )

// Replaces the defendant's Landsréttur verdict row with the one the server
// returned, adding it when the defendant had none yet.
export const mergeAppealVerdict = (
  workingCase: WorkingCase,
  appealVerdict: AppealVerdict,
): WorkingCase => ({
  ...workingCase,
  defendants: workingCase.defendants?.map((defendant) =>
    defendant.id === appealVerdict.defendantId
      ? { ...defendant, appealVerdicts: [appealVerdict] }
      : defendant,
  ),
})

// Restores a defendant's appeal-verdict row after a failed optimistic save.
// The acquittal flag and the date of an appeal to the supreme court are saved
// through mutations of their own, so the row on screen holds their latest
// values. An empty date there means the appeal was removed. With no prior row
// the row is cleared, except for those two records if either has been made.
export const restoreAppealVerdict = (
  workingCase: WorkingCase,
  defendantId: string,
  previous: AppealVerdict | undefined,
): WorkingCase => ({
  ...workingCase,
  defendants: workingCase.defendants?.map((defendant) => {
    if (defendant.id !== defendantId) {
      return defendant
    }

    const current = getAppealVerdict(defendant)

    if (previous) {
      return {
        ...defendant,
        appealVerdicts: [
          {
            ...previous,
            isAcquittedByPublicProsecutionOffice:
              current?.isAcquittedByPublicProsecutionOffice ??
              previous.isAcquittedByPublicProsecutionOffice,
            appealDate:
              current?.appealDate === undefined
                ? previous.appealDate
                : current.appealDate,
          },
        ],
      }
    }

    const hasOwnRecord =
      current?.isAcquittedByPublicProsecutionOffice || current?.appealDate

    return {
      ...defendant,
      appealVerdicts:
        current && hasOwnRecord
          ? [
              {
                id: current.id,
                defendantId: current.defendantId,
                isAcquittedByPublicProsecutionOffice:
                  current.isAcquittedByPublicProsecutionOffice,
                appealDate: current.appealDate,
              },
            ]
          : undefined,
    }
  }),
})

// Optimistic UI patch, mirroring district-court verdict updates: apply the
// change locally first so radios/checkboxes do not flash disabled while the
// request is in flight. Clears fields the backend would clear for the chosen
// serviceRequirement.
export const applyAppealVerdictUpdate = (
  workingCase: WorkingCase,
  update: {
    defendantId: string
    serviceRequirement?: AppealVerdict['serviceRequirement']
    appealDecision?: AppealVerdict['appealDecision']
    serviceInformationForDefendant?: AppealVerdict['serviceInformationForDefendant']
  },
): WorkingCase => ({
  ...workingCase,
  defendants: workingCase.defendants?.map((defendant) => {
    if (defendant.id !== update.defendantId) {
      return defendant
    }

    const current = getAppealVerdict(defendant)
    const serviceRequirement =
      update.serviceRequirement ?? current?.serviceRequirement

    // Optimistic rows may not have a server id yet; mergeAppealVerdict replaces
    // this stub once updateAppealVerdict returns.
    const next: AppealVerdict = {
      id: current?.id ?? `optimistic-${defendant.id}`,
      defendantId: defendant.id,
      ...(current ?? {}),
      ...(update.serviceRequirement !== undefined && {
        serviceRequirement: update.serviceRequirement,
      }),
      ...(update.appealDecision !== undefined && {
        appealDecision: update.appealDecision,
      }),
      ...(update.serviceInformationForDefendant !== undefined && {
        serviceInformationForDefendant: update.serviceInformationForDefendant,
      }),
    }

    if (
      serviceRequirement &&
      serviceRequirement !== ServiceRequirement.NOT_APPLICABLE
    ) {
      next.appealDecision = null
    }

    if (
      serviceRequirement &&
      serviceRequirement !== ServiceRequirement.REQUIRED
    ) {
      next.serviceInformationForDefendant = null
      // Mirror the backend: correcting away from REQUIRED clears the send stamp
      // so confirm can queue delivery again after staff re-select REQUIRED.
      next.sentToServiceDate = null
    }

    return { ...defendant, appealVerdicts: [next] }
  }),
})

// Rows handed to the police whose delivery status has not come back yet.
export const hasAppealVerdictAwaitingServiceStatus = (
  defendants: Pick<Defendant, 'appealVerdicts'>[] | null | undefined,
): boolean =>
  (defendants ?? []).some((defendant) => {
    const appealVerdict = getAppealVerdict(defendant)

    return Boolean(
      appealVerdict?.externalPoliceDocumentId && !appealVerdict.serviceStatus,
    )
  })

export type AppealVerdictServiceBanner = {
  key: string
  title: string
  message: string
  details?: string[]
  type: 'info' | 'success' | 'error'
}

const formatDateAndTime = (date: string): string =>
  `${formatDate(date)} kl. ${formatDate(date, TIME_FORMAT)}`

// One banner per defendant whose Landsréttur verdict is being served, showing
// whether it is still in the service process, has been served or failed.
export const getAppealVerdictServiceBanners = (
  defendants: Pick<
    Defendant,
    | 'id'
    | 'name'
    | 'appealVerdicts'
    | 'appealDefenderNationalId'
    | 'isAppealDefenderConfirmed'
    | 'isAppealDefenderWaived'
  >[],
  {
    // How the banner of a verdict still in the service process words the
    // time it was sent. A page may word it its own way.
    sentToServiceText = 'Dómur fór í birtingu',
    // The lawyer registry, to name the defender a verdict was served on.
    lawyers = [],
  }: { sentToServiceText?: string; lawyers?: Lawyer[] } = {},
): AppealVerdictServiceBanner[] => {
  const banners: AppealVerdictServiceBanner[] = []

  for (const defendant of defendants) {
    const appealVerdict = getAppealVerdict(defendant)

    if (
      appealVerdict?.serviceRequirement !== ServiceRequirement.REQUIRED ||
      !(
        appealVerdict.externalPoliceDocumentId ||
        appealVerdict.sentToServiceDate
      )
    ) {
      continue
    }

    const suffix = defendant.name ? ` - ${defendant.name}` : ''
    const key = `${defendant.id}_appeal_verdict_service_banner`

    if (appealVerdict.serviceStatus === VerdictServiceStatus.FAILED) {
      banners.push({
        key,
        type: 'error',
        title: `Birting dóms Landsréttar mistókst${suffix}`,
        message: appealVerdict.comment?.trim()
          ? appealVerdict.comment
          : 'Ekki tókst að birta dóminn',
      })
    } else if (isSuccessfulVerdictServiceStatus(appealVerdict.serviceStatus)) {
      const isLegalPaper =
        appealVerdict.serviceStatus === VerdictServiceStatus.LEGAL_PAPER
      const servedAt = appealVerdict.serviceDate
        ? isLegalPaper
          ? formatDate(appealVerdict.serviceDate)
          : formatDateAndTime(appealVerdict.serviceDate)
        : undefined

      banners.push({
        key,
        type: 'success',
        title: isLegalPaper
          ? `Dómur Landsréttar birtur í Lögbirtingablaðinu${suffix}`
          : `Dómur Landsréttar birtur${suffix}`,
        ...(isLegalPaper
          ? { message: servedAt ? `Birt ${servedAt}` : 'Birt' }
          : getServedBannerText(
              appealVerdict,
              // The police name the lawyer they served the verdict on. Until
              // they do, it is the lawyer settled before the Court of
              // Appeals, if any. Otherwise the banner names no one.
              findLawyer(
                lawyers,
                appealVerdict.deliveredToDefenderNationalId ??
                  getSettledAppealDefenderNationalId(defendant),
              ),
              servedAt ? `Birt ${servedAt}` : 'Birt',
            )),
      })
    } else if (appealVerdict.sentToServiceDate) {
      banners.push({
        key,
        type: 'info',
        title: `Dómur Landsréttar í birtingarferli${suffix}`,
        message: `${sentToServiceText} ${formatDateAndTime(
          appealVerdict.sentToServiceDate,
        )}`,
      })
    }
  }

  return banners
}
