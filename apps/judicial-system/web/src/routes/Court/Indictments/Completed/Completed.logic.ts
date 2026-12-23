import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  Feature,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import { CaseFileCategory } from '@judicial/judicial-system-web/src/graphql/schema'
import { getLatestDate } from '@judicial/judicial-system-web/src/utils/dateHelpers'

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

  const latestSummonsSent = getLatestDate(
    (verdictAppealCase?.sentAppealSummonses ?? []).map(
      (summons) => summons.sentToCourtOfAppealsDate,
    ),
  )

  if (latestSummonsSent === undefined) {
    return false
  }

  const latestFileSent = getLatestDate(
    (workingCase.caseFiles ?? [])
      .filter(
        (file) =>
          file.category ===
          CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
      )
      .map((file) => file.created),
  )

  return latestFileSent === undefined || latestSummonsSent > latestFileSent
}
