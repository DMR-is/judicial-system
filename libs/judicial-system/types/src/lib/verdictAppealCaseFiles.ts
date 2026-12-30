import { AppealCaseState } from './appealCase'
import type { InstitutionUser } from './user'
import { isPublicProsecutionOfficeUser } from './user'

// The public prosecution office sends files in a verdict appeal once it has
// sent an appeal summons to the court of appeals, and while the appeal is
// still open. A withdrawn or completed appeal takes no more files. The office
// reads every summons of the appeal, so the sent ones are told apart by their
// date.
export const canSendVerdictAppealCaseFiles = (
  user: InstitutionUser | undefined,
  verdictAppealCase:
    | {
        appealState?: AppealCaseState | null
        appealSummonses?:
          | { sentToCourtOfAppealsDate?: Date | string | null }[]
          | null
      }
    | null
    | undefined,
): boolean =>
  isPublicProsecutionOfficeUser(user) &&
  Boolean(verdictAppealCase) &&
  verdictAppealCase?.appealState !== AppealCaseState.WITHDRAWN &&
  verdictAppealCase?.appealState !== AppealCaseState.COMPLETED &&
  (verdictAppealCase?.appealSummonses ?? []).some((summons) =>
    Boolean(summons.sentToCourtOfAppealsDate),
  )
