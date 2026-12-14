import type { CaseFile } from '@judicial/judicial-system-web/src/graphql/schema'
import { CaseFileCategory } from '@judicial/judicial-system-web/src/graphql/schema'

import { getRulingDocuments } from './IndictmentOverview.logic'

const fileOf = (id: string, category: CaseFileCategory): CaseFile =>
  ({ id, category } as CaseFile)

const ruling = fileOf('ruling', CaseFileCategory.RULING)
const courtRecord = fileOf('court-record', CaseFileCategory.COURT_RECORD)
const appealVerdict = fileOf(
  'appeal-verdict',
  CaseFileCategory.VERDICT_APPEAL_RULING,
)
const other = fileOf('other', CaseFileCategory.CRIMINAL_RECORD_UPDATE)

describe('getRulingDocuments', () => {
  it('shows the district court ruling alone as a verdict', () => {
    expect(getRulingDocuments([ruling, courtRecord, other])).toEqual({
      hasRuling: true,
      heading: 'Dómur',
      files: [ruling],
    })
  })

  it('shows the court of appeals verdict alone as a verdict', () => {
    expect(getRulingDocuments([courtRecord, appealVerdict, other])).toEqual({
      hasRuling: false,
      heading: 'Dómur',
      files: [courtRecord, appealVerdict],
    })
  })

  it('shows the district court ruling before the court of appeals verdict', () => {
    expect(
      getRulingDocuments([appealVerdict, courtRecord, ruling, other]),
    ).toEqual({
      hasRuling: true,
      heading: 'Dómur',
      files: [ruling, appealVerdict],
    })
  })

  it('shows the court record when there is no ruling', () => {
    expect(getRulingDocuments([courtRecord, other])).toEqual({
      hasRuling: false,
      heading: 'Þingbók',
      files: [courtRecord],
    })
  })

  it('handles a case without files', () => {
    expect(getRulingDocuments(undefined)).toEqual({
      hasRuling: false,
      heading: 'Þingbók',
      files: [],
    })
  })
})
