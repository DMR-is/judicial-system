import { AppealCaseState } from './appealCase'
import type { InstitutionUser } from './user'
import { isPublicProsecutionOfficeUser } from './user'

// The public prosecution office files the ágrip of a verdict appeal while the
// appeal is still open. A withdrawn or completed appeal takes no more files.
export const canSendVerdictAppealAbstract = (
  user: InstitutionUser | undefined,
  verdictAppealCase:
    | { appealState?: AppealCaseState | null }
    | null
    | undefined,
): boolean =>
  isPublicProsecutionOfficeUser(user) &&
  Boolean(verdictAppealCase) &&
  verdictAppealCase?.appealState !== AppealCaseState.WITHDRAWN &&
  verdictAppealCase?.appealState !== AppealCaseState.COMPLETED
