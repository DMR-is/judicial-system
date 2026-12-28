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
  isVerdictAppealOpenForAdditionalFiles(verdictAppealCase) &&
  (verdictAppealCase?.appealSummonses ?? []).some((summons) =>
    Boolean(summons.sentToCourtOfAppealsDate),
  )

// The parties add additional files (viðbótargögn) to a verdict appeal for as
// long as it is open. A withdrawn or completed appeal takes no more of them.
export const isVerdictAppealOpenForAdditionalFiles = (
  verdictAppealCase:
    | { appealState?: AppealCaseState | null }
    | null
    | undefined,
): boolean =>
  Boolean(verdictAppealCase) &&
  verdictAppealCase?.appealState !== AppealCaseState.WITHDRAWN &&
  verdictAppealCase?.appealState !== AppealCaseState.COMPLETED

// The prosecution's additional files are the appeal prosecutor's to add, from
// the moment the court of appeals has registered its case number. The staff of
// the public prosecution office send their files another way - see
// canSendVerdictAppealCaseFiles.
export const canProsecutorAddVerdictAppealAdditionalFiles = (
  user: { id?: string | null } | undefined,
  appealProsecutorId: string | null | undefined,
  verdictAppealCase:
    | {
        appealState?: AppealCaseState | null
        appealCaseNumber?: string | null
      }
    | null
    | undefined,
): boolean =>
  Boolean(user?.id && user.id === appealProsecutorId) &&
  isVerdictAppealOpenForAdditionalFiles(verdictAppealCase) &&
  Boolean(verdictAppealCase?.appealCaseNumber)
