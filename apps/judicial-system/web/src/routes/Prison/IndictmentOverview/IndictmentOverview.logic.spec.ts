import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { CaseFile } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  CaseFileCategory,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getCaseAppealConclusion,
  getOverviewHeader,
  getRulingDocuments,
  getVerdictServiceDate,
  shouldShowDistrictServiceCertificate,
} from './IndictmentOverview.logic'

type VerdictAppealCase = NonNullable<WorkingCase['verdictAppealCase']>

const districtServiceDate = '2025-05-11T10:00:00.000Z'
const appealServiceDate = '2026-05-12T10:00:00.000Z'

// A verdict appeal the defendant 'appellant' is party to; 'co-defendant' is
// not.
const withVerdictAppeal = (
  appealState: AppealCaseState,
): Pick<WorkingCase, 'verdictAppealCase'> => ({
  verdictAppealCase: {
    id: 'verdict-appeal',
    appealState,
    appealCaseNumber: '555/2026',
    appealRulingDate: '2026-05-10T10:00:00.000Z',
    appealEventLogs: [
      {
        id: 'appealed',
        eventType: AppealEventType.APPEALED,
        defendantId: 'appellant',
        userRole: UserRole.DEFENDER,
        created: '2025-06-01T10:00:00.000Z',
      },
    ],
  } as VerdictAppealCase,
})

describe('getOverviewHeader', () => {
  const workingCase = {
    courtCaseNumber: 'S-123/2025',
    rulingDate: '2025-05-10T10:00:00.000Z',
    ...withVerdictAppeal(AppealCaseState.COMPLETED),
  }

  it("is the district court's number and day of judgment by default", () => {
    expect(getOverviewHeader(workingCase, false)).toEqual({
      caseNumber: 'S-123/2025',
      rulingDate: '2025-05-10T10:00:00.000Z',
    })
  })

  it("is the Court of Appeals' number and day of judgment on its verdict", () => {
    expect(getOverviewHeader(workingCase, true)).toEqual({
      caseNumber: '555/2026',
      rulingDate: '2026-05-10T10:00:00.000Z',
    })
  })

  it('does not fill in from the district court what the Court of Appeals has not recorded', () => {
    expect(
      getOverviewHeader(
        {
          ...workingCase,
          verdictAppealCase: {
            id: 'verdict-appeal',
            appealState: AppealCaseState.COMPLETED,
          } as VerdictAppealCase,
        },
        true,
      ),
    ).toEqual({ caseNumber: undefined, rulingDate: undefined })
  })
})

describe('getVerdictServiceDate', () => {
  const defendant = (id: string, appealVerdictServiceDate?: string) => ({
    id,
    verdict: { id: `${id}-verdict`, serviceDate: districtServiceDate },
    appealVerdicts: [
      { id: `${id}-appeal-verdict`, serviceDate: appealVerdictServiceDate },
    ],
  })

  it("is the service of the Court of Appeals' verdict once it is in effect for the defendant", () => {
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        defendant('appellant', appealServiceDate),
        true,
      ),
    ).toBe(appealServiceDate)
  })

  it("has no date while the Court of Appeals' verdict in effect is not served", () => {
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        defendant('appellant'),
        true,
      ),
    ).toBeUndefined()
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        {
          id: 'appellant',
          verdict: { id: 'v', serviceDate: districtServiceDate },
        },
        true,
      ),
    ).toBeUndefined()
  })

  it('is the service of the district court verdict for a co-defendant not party to the appeal', () => {
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        defendant('co-defendant', appealServiceDate),
        true,
      ),
    ).toBe(districtServiceDate)
  })

  it('is the service of the district court verdict until the verdict appeal is completed', () => {
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.READY_TO_COMPLETE),
        defendant('appellant', appealServiceDate),
        true,
      ),
    ).toBe(districtServiceDate)
  })

  it('is the service of the district court verdict with no verdict appeal', () => {
    expect(
      getVerdictServiceDate(
        {},
        defendant('appellant', appealServiceDate),
        true,
      ),
    ).toBe(districtServiceDate)
  })

  it('is the service of the district court verdict while verdict appeals are hidden', () => {
    expect(
      getVerdictServiceDate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        defendant('appellant', appealServiceDate),
        false,
      ),
    ).toBe(districtServiceDate)
  })
})

describe('shouldShowDistrictServiceCertificate', () => {
  // Sent to the prison administration after the Court of Appeals ruled.
  const sentDefendant = (id: string, externalPoliceDocumentId = 'document') => ({
    id,
    isSentToPrisonAdmin: true,
    sentToPrisonAdminDate: '2026-05-20T10:00:00.000Z',
    verdict: {
      id: `${id}-verdict`,
      serviceDate: districtServiceDate,
      externalPoliceDocumentId,
    },
  })

  it("is hidden for a defendant enforced on the Court of Appeals' verdict", () => {
    expect(
      shouldShowDistrictServiceCertificate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        sentDefendant('appellant'),
        true,
      ),
    ).toBe(false)
  })

  it('is shown for a co-defendant enforced on the district court verdict', () => {
    expect(
      shouldShowDistrictServiceCertificate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        sentDefendant('co-defendant'),
        true,
      ),
    ).toBe(true)
  })

  it('is shown while verdict appeals are hidden', () => {
    expect(
      shouldShowDistrictServiceCertificate(
        withVerdictAppeal(AppealCaseState.COMPLETED),
        sentDefendant('appellant'),
        false,
      ),
    ).toBe(true)
  })

  it('is hidden while the police have no served verdict document', () => {
    expect(
      shouldShowDistrictServiceCertificate(
        {},
        sentDefendant('co-defendant', ''),
        true,
      ),
    ).toBe(false)
  })
})

describe('getCaseAppealConclusion', () => {
  const withCaseAppeal = (
    appealState: AppealCaseState,
  ): Pick<WorkingCase, 'appealCase'> => ({
    appealCase: {
      id: 'case-appeal',
      appealState,
      appealConclusion: 'Hinn kærði úrskurður er staðfestur.',
    },
  })

  it('is the concluding words of a completed case level appeal', () => {
    expect(
      getCaseAppealConclusion(withCaseAppeal(AppealCaseState.COMPLETED), false),
    ).toBe('Hinn kærði úrskurður er staðfestur.')
  })

  it('steps aside once the page follows the verdict appeal', () => {
    expect(
      getCaseAppealConclusion(withCaseAppeal(AppealCaseState.COMPLETED), true),
    ).toBeUndefined()
  })

  it('is undefined while the case level appeal is not completed', () => {
    expect(
      getCaseAppealConclusion(withCaseAppeal(AppealCaseState.RECEIVED), false),
    ).toBeUndefined()
  })

  it('is undefined with no case level appeal', () => {
    expect(getCaseAppealConclusion({}, false)).toBeUndefined()
  })
})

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
