import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  districtCourtVerdictAppealCaseFileCategories,
  Feature,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'

const latestTime = (dates: (string | null | undefined)[]): number | undefined =>
  dates.reduce<number | undefined>((latest, date) => {
    if (!date) {
      return latest
    }

    const time = new Date(date).getTime()

    return latest === undefined || time > latest ? time : latest
  }, undefined)

/**
 * Whether the district court is asked for the files of a verdict appeal.
 *
 * Each appeal summons the public prosecution office sends to the court of
 * appeals asks for them again, so the request stands from the latest summons
 * sent until the district court sends files after it.
 */
export const showsVerdictAppealFilesRequestBanner = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase' | 'caseFiles'>,
  user: User | undefined,
  features: Feature[],
): boolean => {
  const verdictAppealCase = workingCase.verdictAppealCase

  if (
    !features.includes(Feature.INDICTMENT_APPEAL) ||
    !canSendDistrictCourtVerdictAppealCaseFiles(user, verdictAppealCase)
  ) {
    return false
  }

  const latestSummonsSent = latestTime(
    (verdictAppealCase?.sentAppealSummonses ?? []).map(
      (summons) => summons.sentToCourtOfAppealsDate,
    ),
  )

  if (latestSummonsSent === undefined) {
    return false
  }

  const latestFileSent = latestTime(
    (workingCase.caseFiles ?? [])
      .filter(
        (file) =>
          Boolean(
            file.category &&
              districtCourtVerdictAppealCaseFileCategories.includes(
                file.category,
              ),
          ) && (file.rulingFileId ?? null) === null,
      )
      .map((file) => file.created),
  )

  return latestFileSent === undefined || latestSummonsSent > latestFileSent
}
