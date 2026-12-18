import { AppealCaseState } from './appealCase'
import type { InstitutionUser } from './user'
import { isDistrictCourtUser } from './user'

// The district court is asked for the files of a verdict appeal once the
// public prosecution office has sent an appeal summons to the court of
// appeals, and it can send them while the appeal is still open. A withdrawn or
// completed appeal takes no more files.
export const canSendDistrictCourtVerdictAppealCaseFiles = (
  user: InstitutionUser | undefined,
  verdictAppealCase:
    | {
        appealState?: AppealCaseState | null
        sentAppealSummonses?: unknown[] | null
      }
    | null
    | undefined,
): boolean =>
  isDistrictCourtUser(user) &&
  Boolean(verdictAppealCase) &&
  verdictAppealCase?.appealState !== AppealCaseState.WITHDRAWN &&
  verdictAppealCase?.appealState !== AppealCaseState.COMPLETED &&
  (verdictAppealCase?.sentAppealSummonses?.length ?? 0) > 0
