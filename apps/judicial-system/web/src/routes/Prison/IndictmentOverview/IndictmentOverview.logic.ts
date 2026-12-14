import { isAppealVerdictInEffect } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealCaseState } from '@judicial/judicial-system-web/src/graphql/schema'

/**
 * The case number and ruling date in the page heading: the Court of Appeals'
 * once its round is shown, with no district court fallback for a missing
 * value, since that would name the wrong verdict.
 */
export const getOverviewHeader = (
  workingCase: Pick<
    WorkingCase,
    'courtCaseNumber' | 'rulingDate' | 'verdictAppealCase'
  >,
  isCourtOfAppealsVerdict: boolean,
): { caseNumber?: string | null; rulingDate?: string | null } =>
  isCourtOfAppealsVerdict
    ? {
        caseNumber: workingCase.verdictAppealCase?.appealCaseNumber,
        rulingDate: workingCase.verdictAppealCase?.appealRulingDate,
      }
    : {
        caseNumber: workingCase.courtCaseNumber,
        rulingDate: workingCase.rulingDate,
      }

/**
 * When the verdict in effect for the defendant was served: the Court of
 * Appeals' verdict for a party to the completed appeal, the district court's
 * otherwise. No district court fallback for an unserved appeal verdict.
 */
export const getVerdictServiceDate = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<Defendant, 'id' | 'verdict' | 'appealVerdicts'>,
  isIndictmentAppealEnabled: boolean,
): string | null | undefined =>
  isIndictmentAppealEnabled &&
  isAppealVerdictInEffect(workingCase.verdictAppealCase, defendant.id)
    ? defendant.appealVerdicts?.[0]?.serviceDate
    : defendant.verdict?.serviceDate

/**
 * The concluding words of a completed case level appeal, or undefined when the
 * page leaves them out: once it follows the verdict appeal, that appeal's
 * words are the only "Úrskurðarorð Landsréttar" it shows.
 */
export const getCaseAppealConclusion = (
  workingCase: Pick<WorkingCase, 'appealCase'>,
  isCourtOfAppealsVerdict: boolean,
): string | undefined =>
  !isCourtOfAppealsVerdict &&
  workingCase.appealCase?.appealState === AppealCaseState.COMPLETED
    ? workingCase.appealCase.appealConclusion ?? undefined
    : undefined
