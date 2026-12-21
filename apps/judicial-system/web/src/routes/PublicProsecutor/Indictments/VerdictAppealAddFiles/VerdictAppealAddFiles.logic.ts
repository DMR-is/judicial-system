import type { WorkingCase } from '@judicial/judicial-system-web/src/components'

// The appeal is known by the court of appeals' number once it has one; until
// then by the district court's.
export const getVerdictAppealAddFilesCaseNumber = (
  workingCase: Pick<WorkingCase, 'courtCaseNumber' | 'verdictAppealCase'>,
): string | undefined =>
  workingCase.verdictAppealCase?.appealCaseNumber ||
  workingCase.courtCaseNumber ||
  undefined
