import { CaseTableColumnKey } from '../caseTableColumnTypes'
import { CaseTable, pickColumns } from '../caseTableTypes'

const prisonAdminRequestCasesActiveColumnKeys: CaseTableColumnKey[] = [
  'caseNumber',
  'defendants',
  'caseType',
  'rulingDate',
  'requestCaseState',
  'appealCaseState',
  'validFromTo',
]

export const prisonAdminRequestCasesActive: CaseTable = {
  title: 'Virk mál',
  hasMyCasesFilter: false,
  columnKeys: prisonAdminRequestCasesActiveColumnKeys,
  columns: pickColumns(prisonAdminRequestCasesActiveColumnKeys),
}

const prisonAdminRequestCasesDoneColumnKeys: CaseTableColumnKey[] = [
  'caseNumber',
  'defendants',
  'caseType',
  'rulingDate',
  'requestCaseState',
  'appealCaseState',
  'validFromTo',
]

export const prisonAdminRequestCasesDone: CaseTable = {
  title: 'Lokið',
  hasMyCasesFilter: false,
  columnKeys: prisonAdminRequestCasesDoneColumnKeys,
  columns: pickColumns(prisonAdminRequestCasesDoneColumnKeys),
}

// Both indictment lists hold defendants sent on a court of appeals verdict
// beside defendants sent on a district court verdict. The court of appeals'
// case number tells them apart, and the type is that of the conclusion the
// row is about.
const prisonAdminIndictmentsSentToPrisonAdminColumnKeys: CaseTableColumnKey[] =
  [
    'caseNumberAfterVerdictAppeal',
    'defendants',
    'rulingTypeAfterVerdictAppeal',
    'punishmentType',
    'prisonAdminReceivalDate',
    'prisonAdminState',
  ]

export const prisonAdminIndictmentsSentToPrisonAdmin: CaseTable = {
  title: 'Mál til fullnustu',
  hasMyCasesFilter: false,
  columnKeys: prisonAdminIndictmentsSentToPrisonAdminColumnKeys,
  columns: pickColumns(prisonAdminIndictmentsSentToPrisonAdminColumnKeys),
}

const prisonAdminIndictmentsRegisteredRulingColumnKeys: CaseTableColumnKey[] = [
  'caseNumberAfterVerdictAppeal',
  'defendants',
  'rulingTypeAfterVerdictAppeal',
  'punishmentType',
  'prisonAdminReceivalDate',
  'prisonAdminState',
]

export const prisonAdminIndictmentsRegisteredRuling: CaseTable = {
  title: 'Skráðir dómar',
  hasMyCasesFilter: false,
  columnKeys: prisonAdminIndictmentsRegisteredRulingColumnKeys,
  columns: pickColumns(prisonAdminIndictmentsRegisteredRulingColumnKeys),
}
