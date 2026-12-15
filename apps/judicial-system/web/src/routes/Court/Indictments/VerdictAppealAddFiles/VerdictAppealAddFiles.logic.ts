import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  getEarliestStandingAppealDate,
  getStandingAppealSummonsDefendants,
} from '@judicial/judicial-system-web/src/routes/PublicProsecutor/Indictments/AppealSummons/AppealSummons.logic'

// When the verdict was first appealed, the same date the appeal summons
// screen shows: the earliest standing appeal of any defendant.
export const getVerdictAppealDate = (
  workingCase: Pick<WorkingCase, 'defendants' | 'verdictAppealCase'>,
): string | undefined =>
  getEarliestStandingAppealDate(getStandingAppealSummonsDefendants(workingCase))
