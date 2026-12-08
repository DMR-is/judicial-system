import { isAppealVerdictInEffect } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'

/**
 * The case number and the day of judgment the page is headed with. Once the
 * prison administration is shown the Court of Appeals round, both are that
 * court's: its verdict is the one being enforced. Nothing of the district
 * court fills in for a value the Court of Appeals has not recorded - a
 * district court number under this heading would name the wrong verdict.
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
 * The day the verdict that counts for the defendant was served on them: the
 * Court of Appeals' verdict once it is in effect for the defendant, the
 * district court verdict otherwise - also for a co-defendant who was not party
 * to the appeal. A Court of Appeals verdict not yet served has no date; the
 * service of the district court verdict it replaced does not stand in.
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
