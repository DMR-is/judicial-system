import { MockedProvider } from '@apollo/client/testing'
import { render, screen } from '@testing-library/react'

import { formatDate } from '@judicial/judicial-system/formatters'
import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  FeatureContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
  AppealRulingType,
  AppealVerdictReviewDecision,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  IndictmentCaseReviewDecision,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  mockCase,
  mockCaseTableMembershipQuery,
  mockUser,
} from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import IndictmentOverview from './IndictmentOverview'

jest.mock('next/router', () => ({
  useRouter() {
    return { pathname: '', query: {}, push: jest.fn() }
  },
}))

window.scrollTo = jest.fn()

const prisonUser = (institutionType: InstitutionType): User => ({
  ...mockUser(UserRole.PRISON_SYSTEM_STAFF),
  institution: {
    ...mockUser(UserRole.PRISON_SYSTEM_STAFF).institution,
    id: 'prison_institution_id',
    type: institutionType,
  },
})

const districtRulingDate = '2025-05-10T10:00:00.000Z'
const districtServiceDate = '2025-05-11T10:00:00.000Z'
const districtReviewedDate = '2025-05-20T10:00:00.000Z'
const appealRulingDate = '2026-05-10T10:00:00.000Z'
const appealServiceDate = '2026-05-12T10:00:00.000Z'
const appealReviewedDate = '2026-05-25T10:00:00.000Z'

const districtConclusion = 'Ákærði sæti fangelsi í 30 daga.'
const appealConclusion = 'Hinn áfrýjaði dómur skal vera óraskaður.'

// The defendant who appealed, sent to the prison administration on the Court
// of Appeals' verdict. The two rounds were decided differently, so a line of
// one cannot pass for a line of the other.
const appellant = (fields: Partial<Defendant> = {}): Defendant => ({
  id: 'appellant_id',
  name: 'Jón Sigurður Jónsson',
  isSentToPrisonAdmin: true,
  sentToPrisonAdminDate: '2026-06-10T10:00:00.000Z',
  indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
  appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
  appealVerdictReviewedDate: appealReviewedDate,
  verdict: { id: 'verdict_id', serviceDate: districtServiceDate },
  appealVerdicts: [{ id: 'appeal_verdict_id', serviceDate: appealServiceDate }],
  ...fields,
})

const verdictAppealCase = (
  fields: Partial<NonNullable<WorkingCase['verdictAppealCase']>> = {},
) =>
  ({
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.COMPLETED,
    appealCaseNumber: '555/2026',
    appealRulingDate,
    appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
    appealRulingType: AppealRulingType.VERDICT,
    appealConclusion,
    appealAssistant: { id: 'assistant_id', name: 'Loki Lokason' },
    appealJudges: [
      { id: 'j1', displayOrder: 0, user: { id: 'u1', name: 'Dómhildur' } },
      { id: 'j2', displayOrder: 1, user: { id: 'u2', name: 'Þórfríður' } },
      { id: 'j3', displayOrder: 2, user: { id: 'u3', name: 'Dagbjartur' } },
    ],
    appealEventLogs: [
      {
        id: 'appealed_id',
        eventType: AppealEventType.APPEALED,
        defendantId: 'appellant_id',
        userRole: UserRole.DEFENDER,
        created: '2025-06-01T10:00:00.000Z',
      },
    ],
    ...fields,
  } as WorkingCase['verdictAppealCase'])

const appealedCase = (fields: Partial<WorkingCase> = {}): WorkingCase =>
  ({
    ...mockCase(CaseType.INDICTMENT),
    state: CaseState.COMPLETED,
    indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
    courtCaseNumber: 'S-123/2025',
    rulingDate: districtRulingDate,
    judge: { id: 'judge_id', name: 'Kristín Gunnarsdóttir' },
    courtSessions: [{ id: 'court_session_id', ruling: districtConclusion }],
    indictmentReviewer: { id: 'reviewer_id', name: 'Hérað Yfirlesari' },
    indictmentReviewedDate: districtReviewedDate,
    appealProsecutor: { id: 'appeal_prosecutor_id', name: 'Kamilla Haralz' },
    verdictAppealCase: verdictAppealCase(),
    defendants: [appellant()],
    ...fields,
  } as WorkingCase)

const renderOverview = (
  theCase: WorkingCase,
  {
    features = [Feature.INDICTMENT_APPEAL],
    user = prisonUser(InstitutionType.PRISON_ADMIN),
    isLoadingFeatures = false,
  }: { features?: Feature[]; user?: User; isLoadingFeatures?: boolean } = {},
) =>
  render(
    <MockedProvider
      mocks={[...mockCaseTableMembershipQuery('test_id')]}
      addTypename={false}
    >
      <FeatureContext.Provider
        value={{ features, isLoading: isLoadingFeatures }}
      >
        <UserContext.Provider value={{ user }}>
          <IntlProviderWrapper>
            <FormContextWrapper theCase={theCase}>
              <IndictmentOverview />
            </FormContextWrapper>
          </IntlProviderWrapper>
        </UserContext.Provider>
      </FeatureContext.Provider>
    </MockedProvider>,
  )

const expectDistrictCourtRound = () => {
  expect(
    screen.getByRole('heading', { name: 'Mál nr. S-123/2025' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText(
      `Dómsuppkvaðning ${formatDate(districtRulingDate, 'PPP')}`,
    ),
  ).toBeInTheDocument()
  expect(
    screen.getByText(`Dómur birtur ${formatDate(districtServiceDate, 'PPP')}`),
  ).toBeInTheDocument()
  expect(screen.getByText('Hérað Yfirlesari')).toBeInTheDocument()
  expect(
    screen.getByText('Jón Sigurður Jónsson - Áfrýja dómi'),
  ).toBeInTheDocument()
  expect(screen.queryByText('Jón Sigurður Jónsson - Una dómi')).toBeNull()
  expect(
    screen.getByText(formatDate(districtReviewedDate, 'PP') as string),
  ).toBeInTheDocument()

  expect(screen.queryByText('Málsnúmer Landsréttar')).toBeNull()
  expect(screen.queryByText('Kamilla Haralz')).toBeNull()
  expect(screen.queryByText('Dómsorð Landsréttar')).toBeNull()
  expect(screen.queryByText(appealConclusion)).toBeNull()
}

describe('Prison IndictmentOverview', () => {
  describe('on a completed verdict appeal', () => {
    it("heads the page with the Court of Appeals' case number and day of judgment", async () => {
      renderOverview(appealedCase())

      expect(
        await screen.findByRole('heading', { name: 'Mál nr. 555/2026' }),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `Dómsuppkvaðning ${formatDate(appealRulingDate, 'PPP')}`,
        ),
      ).toBeInTheDocument()
      expect(screen.queryByText('Mál nr. S-123/2025')).toBeNull()
      expect(
        screen.queryByText(
          `Dómsuppkvaðning ${formatDate(districtRulingDate, 'PPP')}`,
        ),
      ).toBeNull()
    })

    it('names the Court of Appeals case, its prosecutor, judges and assistant, and no outcome', async () => {
      renderOverview(appealedCase())

      expect(
        await screen.findByText('Málsnúmer Landsréttar'),
      ).toBeInTheDocument()
      expect(screen.getByText('555/2026')).toBeInTheDocument()
      expect(screen.getByText('Saksóknari')).toBeInTheDocument()
      expect(screen.getByText('Dómhildur')).toBeInTheDocument()
      expect(screen.getByText('Þórfríður')).toBeInTheDocument()
      expect(screen.getByText('Dagbjartur')).toBeInTheDocument()
      expect(screen.getByText('Loki Lokason')).toBeInTheDocument()
      expect(screen.queryByText('Lyktir')).toBeNull()
      expect(screen.queryByText('Dagsetning lykta')).toBeNull()
    })

    it("shows the review of the Court of Appeals' verdict in place of the district court review", async () => {
      renderOverview(appealedCase())

      expect(await screen.findByText('Yfirlestur')).toBeInTheDocument()
      // Once as the prosecutor of the appeal, once as its reviewer.
      expect(screen.getAllByText('Kamilla Haralz')).toHaveLength(2)
      expect(screen.getByText('Ákvörðun')).toBeInTheDocument()
      expect(
        screen.getByText('Jón Sigurður Jónsson - Una dómi'),
      ).toBeInTheDocument()
      expect(screen.getByText('Dagsetning áritunar')).toBeInTheDocument()
      expect(
        screen.getByText(formatDate(appealReviewedDate, 'PP') as string),
      ).toBeInTheDocument()

      expect(screen.queryByText('Hérað Yfirlesari')).toBeNull()
      expect(
        screen.queryByText('Jón Sigurður Jónsson - Áfrýja dómi'),
      ).toBeNull()
      expect(
        screen.queryByText(formatDate(districtReviewedDate, 'PP') as string),
      ).toBeNull()
    })

    it('shows the reviewer alone for a defendant sent before the prosecutor decided', async () => {
      renderOverview(
        appealedCase({
          defendants: [
            appellant({
              appealVerdictReviewDecision: null,
              appealVerdictReviewedDate: null,
            }),
          ],
        }),
      )

      expect(await screen.findByText('Yfirlestur')).toBeInTheDocument()
      expect(screen.getAllByText('Kamilla Haralz')).toHaveLength(2)

      // Nothing of the district court round fills in.
      expect(screen.queryByText('Ákvörðun')).toBeNull()
      expect(screen.queryByText('Dagsetning áritunar')).toBeNull()
      expect(screen.queryByText('Jón Sigurður Jónsson - Una dómi')).toBeNull()
      expect(
        screen.queryByText('Jón Sigurður Jónsson - Áfrýja dómi'),
      ).toBeNull()
      expect(screen.queryByText('Hérað Yfirlesari')).toBeNull()
      expect(
        screen.queryByText(formatDate(districtReviewedDate, 'PP') as string),
      ).toBeNull()
    })

    it('shows no review at all when the appeal has no prosecutor on record', async () => {
      renderOverview(appealedCase({ appealProsecutor: null }))

      await screen.findByText('Málsnúmer Landsréttar')
      expect(screen.queryByText('Yfirlestur')).toBeNull()
      expect(screen.queryByText('Ákvörðun')).toBeNull()
      expect(screen.queryByText('Dagsetning áritunar')).toBeNull()
      expect(screen.queryByText('Hérað Yfirlesari')).toBeNull()
    })

    it("shows the Court of Appeals' concluding words below the district court's", async () => {
      renderOverview(appealedCase())

      const districtTitle = await screen.findByText('Dómsorð héraðsdóms')
      const appealTitle = screen.getByText('Dómsorð Landsréttar')

      expect(screen.getByText(districtConclusion)).toBeInTheDocument()
      expect(screen.getByText(appealConclusion)).toBeInTheDocument()
      expect(
        districtTitle.compareDocumentPosition(appealTitle) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('titles the concluding words of a ruling as Úrskurðarorð', async () => {
      renderOverview(
        appealedCase({
          verdictAppealCase: verdictAppealCase({
            appealRulingType: AppealRulingType.RULING,
          }),
        }),
      )

      expect(
        await screen.findByText('Úrskurðarorð Landsréttar'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Dómsorð Landsréttar')).toBeNull()
    })

    it("leaves out a case level appeal's concluding words", async () => {
      const caseAppealConclusion = 'Hinn kærði úrskurður er staðfestur.'

      renderOverview(
        appealedCase({
          appealCase: {
            id: 'case_appeal_id',
            appealState: AppealCaseState.COMPLETED,
            appealConclusion: caseAppealConclusion,
          },
          verdictAppealCase: verdictAppealCase({
            appealRulingType: AppealRulingType.RULING,
          }),
        }),
      )

      expect(await screen.findByText(appealConclusion)).toBeInTheDocument()
      expect(screen.getAllByText('Úrskurðarorð Landsréttar')).toHaveLength(1)
      expect(screen.queryByText(caseAppealConclusion)).toBeNull()
    })

    it("reads the service of the Court of Appeals' verdict for a defendant it is in effect for", async () => {
      renderOverview(appealedCase())

      expect(
        await screen.findByText(
          `Dómur birtur ${formatDate(appealServiceDate, 'PPP')}`,
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(
          `Dómur birtur ${formatDate(districtServiceDate, 'PPP')}`,
        ),
      ).toBeNull()
    })

    it('reads the service of the district court verdict for a co-defendant not party to the appeal', async () => {
      renderOverview(
        appealedCase({
          defendants: [
            appellant(),
            appellant({
              id: 'co_defendant_id',
              name: 'Anna Önnudóttir',
              appealVerdictReviewDecision: null,
              appealVerdictReviewedDate: null,
              appealVerdicts: [],
            }),
          ],
        }),
      )

      // The page is still headed with the Court of Appeals' case.
      expect(
        await screen.findByRole('heading', { name: 'Mál nr. 555/2026' }),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `Dómur birtur ${formatDate(appealServiceDate, 'PPP')}`,
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `Dómur birtur ${formatDate(districtServiceDate, 'PPP')}`,
        ),
      ).toBeInTheDocument()
    })

    it('lists the district court service certificate only for a co-defendant enforced on that verdict', async () => {
      const servedVerdict = {
        id: 'verdict_id',
        serviceDate: districtServiceDate,
        externalPoliceDocumentId: 'police_document_id',
      }

      renderOverview(
        appealedCase({
          defendants: [
            appellant({ verdict: servedVerdict }),
            appellant({
              id: 'co_defendant_id',
              name: 'Defendant Two',
              verdict: servedVerdict,
              appealVerdicts: [],
            }),
          ],
        }),
      )

      expect(
        await screen.findByText('Birtingarvottorð Defendant Two.pdf'),
      ).toBeInTheDocument()
      expect(
        screen.queryByText('Birtingarvottorð Jón Sigurður Jónsson.pdf'),
      ).toBeNull()
    })
  })

  // Features not loaded yet read as hidden. The page must not head itself with
  // the district court's number in the meantime.
  it('waits for the features before saying which verdict it is about', () => {
    renderOverview(appealedCase(), { features: [], isLoadingFeatures: true })

    expect(screen.queryByText('Mál nr. S-123/2025')).toBeNull()
    expect(screen.queryByText('Mál nr. 555/2026')).toBeNull()
    expect(screen.queryByText('Dómsorð héraðsdóms')).toBeNull()
  })

  it('stays on the district court round while verdict appeals are hidden', async () => {
    renderOverview(appealedCase(), { features: [] })

    await screen.findByText('Dómsorð héraðsdóms')
    expectDistrictCourtRound()
  })

  it('stays on the district court round until the verdict appeal is completed', async () => {
    renderOverview(
      appealedCase({
        verdictAppealCase: verdictAppealCase({
          appealState: AppealCaseState.READY_TO_COMPLETE,
        }),
      }),
    )

    await screen.findByText('Dómsorð héraðsdóms')
    expectDistrictCourtRound()
  })

  it('shows prison staff nothing of the Court of Appeals round', async () => {
    renderOverview(appealedCase(), {
      user: prisonUser(InstitutionType.PRISON),
    })

    await screen.findByText('Dómsorð héraðsdóms')
    expect(
      screen.getByRole('heading', { name: 'Mál nr. S-123/2025' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Málsnúmer Landsréttar')).toBeNull()
    expect(screen.queryByText('Kamilla Haralz')).toBeNull()
    expect(screen.queryByText('Dómsorð Landsréttar')).toBeNull()
  })
})
