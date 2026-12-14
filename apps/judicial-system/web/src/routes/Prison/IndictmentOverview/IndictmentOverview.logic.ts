import type { CaseFile } from '@judicial/judicial-system-web/src/graphql/schema'
import { CaseFileCategory } from '@judicial/judicial-system-web/src/graphql/schema'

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
