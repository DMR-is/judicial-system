import {
  getEnforcedVerdict,
  isAppealVerdictInEffect,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  CaseFile,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  CaseFileCategory,
} from '@judicial/judicial-system-web/src/graphql/schema'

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
 * Whether the page lists the service certificate of the defendant's district
 * court verdict. A certificate exists once the police have the verdict and
 * report it served. It is left out for a defendant enforced on the Court of
 * Appeals' verdict, who was sent on that verdict and not the one it replaced;
 * a co-defendant enforced on the district court verdict keeps theirs.
 */
export const shouldShowDistrictServiceCertificate = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<
    Defendant,
    'id' | 'verdict' | 'isSentToPrisonAdmin' | 'sentToPrisonAdminDate'
  >,
  isIndictmentAppealEnabled: boolean,
): boolean =>
  Boolean(
    defendant.verdict?.serviceDate &&
      defendant.verdict.externalPoliceDocumentId,
  ) &&
  !(
    isIndictmentAppealEnabled &&
    getEnforcedVerdict(workingCase.verdictAppealCase, defendant) ===
      'COURT_OF_APPEALS'
  )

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

type RulingDocuments = {
  hasRuling: boolean
  heading: 'Dómur' | 'Þingbók'
  files: CaseFile[]
}

// The district court ruling, or its court record when there is no ruling,
// followed by the court of appeals verdict once the appeal has one. Either
// ruling makes the section a verdict rather than a court record.
export const getRulingDocuments = (
  caseFiles?: CaseFile[] | null,
): RulingDocuments => {
  const filesOf = (category: CaseFileCategory) =>
    caseFiles?.filter((file) => file.category === category) ?? []

  const rulingFiles = filesOf(CaseFileCategory.RULING)
  const verdictAppealRulingFiles = filesOf(
    CaseFileCategory.VERDICT_APPEAL_RULING,
  )
  const hasRuling = rulingFiles.length > 0

  return {
    hasRuling,
    heading:
      hasRuling || verdictAppealRulingFiles.length > 0 ? 'Dómur' : 'Þingbók',
    files: [
      ...(hasRuling ? rulingFiles : filesOf(CaseFileCategory.COURT_RECORD)),
      ...verdictAppealRulingFiles,
    ],
  }
}
