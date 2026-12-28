import type { FC, PropsWithChildren } from 'react'
import { useState } from 'react'
import { MockedProvider } from '@apollo/client/testing'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { formatDate } from '@judicial/judicial-system/formatters'
import {
  Feature,
  getIndictmentAppealDeadline,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import type {
  AppealVerdict,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseType,
  AppealCourtSessionType,
  AppealEventType,
  AppealRulingType,
  AppealVerdictReviewDecision,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  IndictmentCaseReviewDecision,
  InstitutionType,
  ServiceRequirement,
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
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

// A public prosecution reviewer assigned to the case so the review decision
// section is displayed.
const reviewerUser: User = {
  ...mockUser(UserRole.PROSECUTOR),
  id: 'reviewer_id',
  institution: {
    ...mockUser(UserRole.PROSECUTOR).institution,
    id: 'reviewer_institution_id',
    type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
  },
}

const mockPush = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '',
      push: mockPush,
    }
  },
}))

// The radios only change the working case; confirming saves through
// updateDefendants. The state update is kept real so a click is visible to the
// page, the server call is recorded.
const mockUpdateDefendants = jest.fn()

jest.mock('../../../../utils/hooks/useDefendants', () => ({
  __esModule: true,
  default: () => ({
    updateDefendants: mockUpdateDefendants,
    updateDefendantState: (
      {
        caseId: _caseId,
        defendantId,
        ...update
      }: { caseId: string; defendantId: string },
      setWorkingCase: (fn: (prev: WorkingCase) => WorkingCase) => void,
    ) =>
      setWorkingCase((prev) => ({
        ...prev,
        defendants: prev.defendants?.map((d) =>
          d.id === defendantId ? { ...d, ...update } : d,
        ),
      })),
  }),
}))

// A form context whose working case actually updates, unlike the shared
// wrapper's jest.fn setter.
const StatefulFormContext: FC<
  PropsWithChildren<{ initialCase: WorkingCase }>
> = ({ initialCase, children }) => {
  const [workingCase, setWorkingCase] = useState<WorkingCase>(initialCase)

  return (
    <FormContext.Provider
      value={{
        workingCase,
        setWorkingCase,
        isLoadingWorkingCase: false,
        caseNotFound: false,
        isCaseUpToDate: true,
        refreshCase: jest.fn(),
        getCase: jest.fn(),
        isCreating: false,
      }}
    >
      {children}
    </FormContext.Provider>
  )
}

window.scrollTo = jest.fn()

describe('Prosecutor IndictmentOverview', () => {
  it('should not render a review decision for a defendant whose indictment was cancelled or dismissed (completed for some)', async () => {
    const { container } = render(
      <MockedProvider
        mocks={[...mockCaseTableMembershipQuery('test_id')]}
        addTypename={false}
      >
        <UserContext.Provider value={{ user: reviewerUser }}>
          <IntlProviderWrapper>
            <FormContextWrapper
              theCase={{
                ...mockCase(CaseType.INDICTMENT),
                state: CaseState.COMPLETED,
                indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
                // Reviewer matches the current user so the review decision
                // section is displayed.
                indictmentReviewer: { id: reviewerUser.id },
                defendants: [
                  {
                    id: 'dismissed_defendant_id',
                    created: '2020-09-16T19:50:08.033Z',
                    modified: '2020-09-16T19:51:39.466Z',
                    caseId: 'test_id',
                    name: 'Dismissed Defendant',
                    indictmentReviewDecision: null,
                    indictmentCancelledOrDismissedState: {
                      time: '2020-09-16T19:50:08.033Z',
                      type: CaseIndictmentRulingDecision.DISMISSAL,
                    },
                  },
                  {
                    id: 'active_defendant_id',
                    created: '2020-09-16T19:50:08.033Z',
                    modified: '2020-09-16T19:51:39.466Z',
                    caseId: 'test_id',
                    name: 'Active Defendant',
                    indictmentReviewDecision: null,
                  },
                ],
              }}
            >
              <IndictmentOverview />
            </FormContextWrapper>
          </IntlProviderWrapper>
        </UserContext.Provider>
      </MockedProvider>,
    )

    // The active defendant gets a review decision radio group...
    await waitFor(() =>
      expect(
        container.querySelector('#review-option-appeal-active_defendant_id'),
      ).toBeInTheDocument(),
    )

    // ...but the dismissed defendant does not.
    expect(
      container.querySelector('#review-option-appeal-dismissed_defendant_id'),
    ).not.toBeInTheDocument()
  })

  describe('confirming the review decisions', () => {
    // Two defendants; the first was already reviewed as ACCEPT, the second is
    // still undecided.
    const reviewCase = (): WorkingCase => ({
      ...mockCase(CaseType.INDICTMENT),
      state: CaseState.COMPLETED,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      indictmentReviewer: { id: reviewerUser.id },
      defendants: [
        {
          id: 'reviewed_defendant_id',
          name: 'Reviewed Defendant',
          indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
        },
        {
          id: 'undecided_defendant_id',
          name: 'Undecided Defendant',
          indictmentReviewDecision: null,
        },
      ],
    })

    const renderReview = () =>
      render(
        <MockedProvider
          mocks={[...mockCaseTableMembershipQuery('test_id')]}
          addTypename={false}
        >
          <UserContext.Provider value={{ user: reviewerUser }}>
            <IntlProviderWrapper>
              <StatefulFormContext initialCase={reviewCase()}>
                <IndictmentOverview />
                {/* Modals portal into this container, normally supplied by
                    PageLayout */}
                <div id="modal" />
              </StatefulFormContext>
            </IntlProviderWrapper>
          </UserContext.Provider>
        </MockedProvider>,
      )

    beforeEach(() => {
      mockUpdateDefendants.mockReset()
      mockPush.mockReset()
      mockUpdateDefendants.mockResolvedValue(true)
    })

    it('opens one confirmation for the case and saves only the decisions that changed', async () => {
      const { container } = renderReview()

      await waitFor(() =>
        expect(
          container.querySelector(
            '#review-option-appeal-undecided_defendant_id',
          ),
        ).toBeInTheDocument(),
      )
      expect(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      ).toBeDisabled()

      await userEvent.click(
        screen.getByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-undecided_defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )

      // One modal, whatever the number of defendants.
      expect(await screen.findAllByText('Staðfesta ákvörðun')).toHaveLength(1)

      await userEvent.click(screen.getByRole('button', { name: 'Staðfesta' }))

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockUpdateDefendants).toHaveBeenCalledWith('test_id', [
        {
          defendantId: 'undecided_defendant_id',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        },
      ])
      await waitFor(() => expect(mockPush).toHaveBeenCalled())
    })

    // The decisions are saved together, so a failed save saved none of them
    // and a retry sends them all again.
    it('saves every changed decision in one request and resends them all after a failure', async () => {
      mockUpdateDefendants.mockResolvedValue(false)
      const { container } = renderReview()

      await waitFor(() =>
        expect(
          container.querySelector(
            '#review-option-appeal-undecided_defendant_id',
          ),
        ).toBeInTheDocument(),
      )
      // Change both: the reviewed one flips to APPEAL, the undecided one is
      // set.
      await userEvent.click(
        screen.getByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-reviewed_defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-undecided_defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )
      await userEvent.click(
        await screen.findByRole('button', { name: 'Staðfesta' }),
      )

      const bothDecisions = [
        {
          defendantId: 'reviewed_defendant_id',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        },
        {
          defendantId: 'undecided_defendant_id',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        },
      ]

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockUpdateDefendants).toHaveBeenCalledWith(
        'test_id',
        bothDecisions,
      )
      expect(mockPush).not.toHaveBeenCalled()

      mockUpdateDefendants.mockClear()
      mockUpdateDefendants.mockResolvedValue(true)
      await userEvent.click(screen.getByRole('button', { name: 'Staðfesta' }))

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockUpdateDefendants).toHaveBeenCalledWith(
        'test_id',
        bothDecisions,
      )
      await waitFor(() => expect(mockPush).toHaveBeenCalled())
    })

    it('stays on the page when a save fails', async () => {
      mockUpdateDefendants.mockResolvedValue(false)
      const { container } = renderReview()

      await waitFor(() =>
        expect(
          container.querySelector(
            '#review-option-appeal-undecided_defendant_id',
          ),
        ).toBeInTheDocument(),
      )
      await userEvent.click(
        screen.getByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-undecided_defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )
      await userEvent.click(
        await screen.findByRole('button', { name: 'Staðfesta' }),
      )

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockPush).not.toHaveBeenCalled()
    })
  })

  describe('the verdict appeal the decision comes to', () => {
    // A ruling pronounced long enough ago that the prosecution's deadline still
    // runs, so nothing here is a late appeal unless a test says so.
    const rulingDate = new Date(
      Date.now() - 2 * 24 * 60 * 60 * 1000,
    ).toISOString()
    const openDeadline = new Date(
      Date.now() + 26 * 24 * 60 * 60 * 1000,
    ).toISOString()

    const appealCase = (
      theCase: Partial<WorkingCase> & {
        verdictAppealCase?: WorkingCase['verdictAppealCase']
      },
    ): WorkingCase => ({
      ...mockCase(CaseType.INDICTMENT),
      state: CaseState.COMPLETED,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      indictmentReviewer: { id: reviewerUser.id },
      rulingDate,
      indictmentAppealDeadline: openDeadline,
      defendants: [
        {
          id: 'defendant_id',
          name: 'Gervi Gervason',
          indictmentReviewDecision: null,
          verdict: {
            id: 'verdict_id',
            appealDecision: VerdictAppealDecision.ACCEPT,
          },
        },
      ],
      ...theCase,
    })

    const renderCase = (theCase: WorkingCase, features: Feature[] = []) =>
      render(
        <MockedProvider
          mocks={[...mockCaseTableMembershipQuery('test_id')]}
          addTypename={false}
        >
          <FeatureContext.Provider value={{ features, isLoading: false }}>
            <UserContext.Provider value={{ user: reviewerUser }}>
              <IntlProviderWrapper>
                <StatefulFormContext initialCase={theCase}>
                  <IndictmentOverview />
                  <div id="modal" />
                </StatefulFormContext>
              </IntlProviderWrapper>
            </UserContext.Provider>
          </FeatureContext.Provider>
        </MockedProvider>,
      )

    beforeEach(() => {
      mockUpdateDefendants.mockReset()
      mockPush.mockReset()
      mockUpdateDefendants.mockResolvedValue(true)
    })

    // The card the reviewer reads before deciding: where the defendant stands,
    // and how long the prosecution has left.
    it('shows the defendant stance and the prosecution deadline', async () => {
      renderCase(appealCase({}))

      expect(
        await screen.findByText('• Afstaða dómfellda: Unir dómi'),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `• Áfrýjunarfrestur ákæruvalds: ${formatDate(openDeadline)}`,
        ),
      ).toBeInTheDocument()
    })

    it('reports the appeal on the card once the prosecution has made it', async () => {
      renderCase(
        appealCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.APPEALED,
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-05-25T10:00:00.000Z',
                eventType: AppealEventType.APPEALED,
                defendantId: 'defendant_id',
                userRole: UserRole.PROSECUTOR,
              },
            ],
          },
        }),
      )

      expect(
        await screen.findByText('• Ákæruvaldið áfrýjaði 25.05.2026'),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(/Áfrýjunarfrestur ákæruvalds/),
      ).not.toBeInTheDocument()
    })

    it('spells out every decision being confirmed', async () => {
      renderCase(appealCase({}))

      await userEvent.click(
        await screen.findByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )

      expect(
        await screen.findByText('Viltu staðfesta eftirfarandi ákvörðun:'),
      ).toBeInTheDocument()
      expect(screen.getByText('Gervi Gervason:')).toBeInTheDocument()
      // The page footer carries a "Til baka" of its own, so the modal's is
      // picked out by its own test id.
      expect(screen.getByTestId('modalSecondaryButton')).toHaveTextContent(
        'Til baka',
      )
    })

    // The deadline is soft: the appeal goes through, but the reviewer is told
    // it is late before confirming.
    it('warns before an appeal made after the deadline', async () => {
      const expired = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      renderCase(appealCase({ indictmentAppealDeadline: expired }), [
        Feature.INDICTMENT_APPEAL,
      ])

      await userEvent.click(
        await screen.findByLabelText('Áfrýja héraðsdómi til Landsréttar', {
          selector: '#review-option-appeal-defendant_id',
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )

      expect(
        await screen.findByText('Áfrýjun eftir að fresti lauk'),
      ).toBeInTheDocument()
      expect(
        screen.getByText(`Áfrýjunarfrestur rann út ${formatDate(expired)}.`),
      ).toBeInTheDocument()
    })

    // Once the court of appeals has the appeal, the decision that made it is no
    // longer the reviewer's to change. Once that court has completed it, the
    // page is about its verdict instead (see 'reviewing the court of appeals
    // verdict').
    it('locks the decision once the court of appeals has received the appeal', async () => {
      const { container } = renderCase(
        appealCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-05-25T10:00:00.000Z',
                eventType: AppealEventType.APPEALED,
                defendantId: 'defendant_id',
                userRole: UserRole.PROSECUTOR,
              },
            ],
          },
        }),
        [Feature.INDICTMENT_APPEAL],
      )

      await waitFor(() =>
        expect(
          container.querySelector('#review-option-appeal-defendant_id'),
        ).toBeDisabled(),
      )
      expect(
        container.querySelector('#review-option-accept-defendant_id'),
      ).toBeDisabled()
      expect(
        screen.queryByRole('button', { name: 'Ljúka yfirlestri' }),
      ).not.toBeInTheDocument()
    })

    // The appeal settles the decision for the defendants it concerns. A
    // co-defendant who neither appealed nor was appealed against is still
    // decided on - locked with the others they would be left undecided for
    // good - but the prosecution can no longer appeal regarding them: the
    // court of appeals has the case as it stands, and the backend refuses to
    // add to it.
    it.each([AppealCaseState.RECEIVED, AppealCaseState.READY_TO_COMPLETE])(
      'leaves accepting the verdict open for a co-defendant the appeal does not concern while it is %s',
      async (appealState) => {
        const { container } = renderCase(
          appealCase({
            defendants: [
              {
                id: 'defendant_id',
                name: 'Gervi Gervason',
                indictmentReviewDecision: null,
              },
              {
                id: 'co_defendant_id',
                name: 'Annar Gervason',
                indictmentReviewDecision: null,
              },
            ],
            verdictAppealCase: {
              id: 'verdict_appeal_case_id',
              appealState,
              // The first defendant appealed before the reviewer decided.
              appealEventLogs: [
                {
                  id: 'event_id',
                  created: '2026-05-25T10:00:00.000Z',
                  eventType: AppealEventType.APPEALED,
                  defendantId: 'defendant_id',
                  userRole: UserRole.DEFENDER,
                },
              ],
            },
          }),
          [Feature.INDICTMENT_APPEAL],
        )

        await waitFor(() =>
          expect(
            container.querySelector('#review-option-appeal-co_defendant_id'),
          ).toBeDisabled(),
        )
        expect(
          container.querySelector('#review-option-accept-co_defendant_id'),
        ).not.toBeDisabled()
        expect(
          container.querySelector('#review-option-appeal-defendant_id'),
        ).toBeDisabled()
        expect(
          container.querySelector('#review-option-accept-defendant_id'),
        ).toBeDisabled()
        // The appellant has no decision and can get none; that must not hold
        // up the co-defendant.
        expect(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        ).toBeDisabled()

        await userEvent.click(
          screen.getByLabelText('Una héraðsdómi', {
            selector: '#review-option-accept-co_defendant_id',
          }),
        )
        await userEvent.click(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        )
        await userEvent.click(
          await screen.findByRole('button', { name: 'Staðfesta' }),
        )

        await waitFor(() =>
          expect(mockUpdateDefendants).toHaveBeenCalledWith('test_id', [
            {
              defendantId: 'co_defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
            },
          ]),
        )
      },
    )

    // Accepting is the one choice a co-defendant has left, so one accepted
    // before the court of appeals received the appeal is settled: nothing on
    // the page offers a change that could never be made.
    it('treats a co-defendant accepted before the appeal was received as settled', async () => {
      const { container } = renderCase(
        appealCase({
          defendants: [
            {
              id: 'defendant_id',
              name: 'Gervi Gervason',
              indictmentReviewDecision: null,
            },
            {
              id: 'co_defendant_id',
              name: 'Annar Gervason',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
            },
          ],
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-05-25T10:00:00.000Z',
                eventType: AppealEventType.APPEALED,
                defendantId: 'defendant_id',
                userRole: UserRole.DEFENDER,
              },
            ],
          },
        }),
        [Feature.INDICTMENT_APPEAL],
      )

      await waitFor(() =>
        expect(
          container.querySelector('#review-option-accept-co_defendant_id'),
        ).toBeDisabled(),
      )
      expect(
        container.querySelector('#review-option-appeal-co_defendant_id'),
      ).toBeDisabled()
      expect(
        screen.queryByRole('button', { name: 'Breyta ákvörðun' }),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Ljúka yfirlestri' }),
      ).not.toBeInTheDocument()
    })

    // While the appeal is still the reviewer's, the decision stays theirs,
    // alongside the appeal's progress for as long as the appeal stands.
    it.each([
      [AppealCaseState.APPEALED, true],
      [AppealCaseState.WITHDRAWN, false],
    ])(
      'leaves the decision open while the appeal is %s',
      async (appealState, showsAppealProgress) => {
        const { container } = renderCase(
          appealCase({
            verdictAppealCase: {
              id: 'verdict_appeal_case_id',
              appealState,
              appealEventLogs: [],
            },
          }),
          [Feature.INDICTMENT_APPEAL],
        )

        await waitFor(() =>
          expect(
            container.querySelector('#review-option-appeal-defendant_id'),
          ).not.toBeDisabled(),
        )
        expect(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        ).toBeInTheDocument()
        expect(Boolean(screen.queryByText('Áfrýjunarferli'))).toBe(
          showsAppealProgress,
        )
      },
    )

    // Once the court of appeals has called its sessions, they are on the
    // prosecutor's agenda the way a district court session is: every one of
    // them, with its type, date, time and courtroom.
    describe('the sessions the court of appeals has called', () => {
      const daysFromNow = (days: number, hours: number): Date => {
        const date = new Date()
        date.setDate(date.getDate() + days)
        date.setHours(hours, 15, 0, 0)

        return date
      }
      const mainHearing = daysFromNow(30, 9)
      const preparatoryHearing = daysFromNow(10, 13)

      const withSessions = (appealState: AppealCaseState) =>
        appealCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState,
            appealEventLogs: [],
            courtSessions: [
              {
                id: 'main_hearing_id',
                sessionType: AppealCourtSessionType.MAIN_HEARING,
                sessionDate: mainHearing.toISOString(),
                courtRoom: '101',
              },
              {
                id: 'preparatory_hearing_id',
                sessionType: AppealCourtSessionType.PREPARATORY_HEARING,
                sessionDate: preparatoryHearing.toISOString(),
                courtRoom: '102',
              },
            ],
          },
        })

      it('puts every booked session on the one agenda card', async () => {
        renderCase(withSessions(AppealCaseState.RECEIVED), [
          Feature.INDICTMENT_APPEAL,
        ])

        expect(await screen.findByText('Á dagskrá')).toBeInTheDocument()
        expect(screen.getAllByText('Á dagskrá')).toHaveLength(1)
        expect(screen.getByText('Aðalmeðferð')).toBeInTheDocument()
        expect(
          screen.getByText(formatDate(mainHearing, 'PPPp') ?? ''),
        ).toBeInTheDocument()
        expect(screen.getByText('Dómsalur 101')).toBeInTheDocument()
        expect(screen.getByText('Undirbúningsþinghald')).toBeInTheDocument()
        expect(
          screen.getByText(formatDate(preparatoryHearing, 'PPPp') ?? ''),
        ).toBeInTheDocument()
        expect(screen.getByText('Dómsalur 102')).toBeInTheDocument()
      })

      // A log of what the court called, so the entries stay once it has ruled.
      it('keeps the entries once the court of appeals has ruled', async () => {
        renderCase(withSessions(AppealCaseState.COMPLETED), [
          Feature.INDICTMENT_APPEAL,
        ])

        expect(await screen.findByText('Á dagskrá')).toBeInTheDocument()
        expect(screen.getByText('Aðalmeðferð')).toBeInTheDocument()
        expect(screen.getByText('Undirbúningsþinghald')).toBeInTheDocument()
      })
    })

    describe('the concluding words of the court of appeals', () => {
      const conclusion = 'Hinn áfrýjaði dómur skal vera óraskaður.'

      const withConclusion = (appealState: AppealCaseState) =>
        appealCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState,
            appealEventLogs: [],
            appealConclusion: conclusion,
          },
        })

      it('shows them once the verdict appeal is completed', async () => {
        renderCase(withConclusion(AppealCaseState.COMPLETED))

        expect(
          await screen.findByText('Dómsorð Landsréttar'),
        ).toBeInTheDocument()
        expect(screen.getByText(conclusion)).toBeInTheDocument()
      })

      it('does not show them before the verdict appeal is completed', async () => {
        renderCase(withConclusion(AppealCaseState.READY_TO_COMPLETE))

        await screen.findByText('• Afstaða dómfellda: Unir dómi')
        expect(
          screen.queryByText('Dómsorð Landsréttar'),
        ).not.toBeInTheDocument()
        expect(screen.queryByText(conclusion)).not.toBeInTheDocument()
      })
    })
  })

  // The case is back from the court of appeals and the prosecutor who argued
  // the appeal decides on that court's verdict.
  describe('reviewing the court of appeals verdict', () => {
    const appealProsecutorUser: User = {
      ...reviewerUser,
      id: 'appeal_prosecutor_id',
    }
    const appealRulingDate = new Date(
      Date.now() - 2 * 24 * 60 * 60 * 1000,
    ).toISOString()
    const { deadlineDate } = getIndictmentAppealDeadline({
      baseDate: new Date(appealRulingDate),
    })

    // The prosecution appealed regarding both defendants with a verdict, so
    // the court of appeals verdict is the one that counts for each of them.
    const appealedRegarding = (defendantId: string) => ({
      id: `${defendantId}_appealed`,
      created: '2026-05-25T10:00:00.000Z',
      eventType: AppealEventType.APPEALED,
      defendantId,
      userRole: UserRole.PROSECUTOR,
    })
    const appellantEvents = [
      appealedRegarding('decided_defendant_id'),
      appealedRegarding('undecided_defendant_id'),
    ]

    const returnedCase = (theCase: Partial<WorkingCase> = {}): WorkingCase => ({
      ...mockCase(CaseType.INDICTMENT),
      state: CaseState.COMPLETED,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      indictmentReviewer: { id: 'another_reviewer_id' },
      appealProsecutor: {
        id: appealProsecutorUser.id,
        name: 'Appeal Prosecutor',
      },
      verdictAppealCase: {
        id: 'verdict_appeal_case_id',
        appealState: AppealCaseState.COMPLETED,
        appealRulingDate,
        appealEventLogs: appellantEvents,
      },
      defendants: [
        {
          id: 'decided_defendant_id',
          name: 'Decided Defendant',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
          // Served, so the district court round has an alert to show.
          verdict: {
            id: 'verdict_id',
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
            serviceDate: '2020-09-16T19:50:08.033Z',
          },
        },
        {
          id: 'undecided_defendant_id',
          name: 'Undecided Defendant',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          appealVerdictReviewDecision: null,
        },
        {
          id: 'dismissed_defendant_id',
          name: 'Dismissed Defendant',
          indictmentCancelledOrDismissedState: {
            type: CaseIndictmentRulingDecision.DISMISSAL,
            time: '2020-09-16T19:50:08.033Z',
          },
        },
      ],
      ...theCase,
    })

    const renderCase = (
      theCase: WorkingCase,
      user: User = appealProsecutorUser,
      features: Feature[] = [Feature.INDICTMENT_APPEAL],
    ) =>
      render(
        <MockedProvider
          mocks={[...mockCaseTableMembershipQuery('test_id')]}
          addTypename={false}
        >
          <FeatureContext.Provider value={{ features, isLoading: false }}>
            <UserContext.Provider value={{ user }}>
              <IntlProviderWrapper>
                <StatefulFormContext initialCase={theCase}>
                  <IndictmentOverview />
                  <div id="modal" />
                </StatefulFormContext>
              </IntlProviderWrapper>
            </UserContext.Provider>
          </FeatureContext.Provider>
        </MockedProvider>,
      )

    const acceptOf = (defendantId: string) =>
      `#appeal-verdict-review-ACCEPT-${defendantId}`
    const requestOf = (defendantId: string) =>
      `#appeal-verdict-review-REQUEST_LEAVE_TO_APPEAL-${defendantId}`

    beforeEach(() => {
      mockUpdateDefendants.mockReset()
      mockPush.mockReset()
      mockUpdateDefendants.mockResolvedValue(true)
    })

    it('offers the decision for every defendant the appeal concerned', async () => {
      const { container } = renderCase(returnedCase())

      await waitFor(() =>
        expect(
          container.querySelector(acceptOf('undecided_defendant_id')),
        ).toBeInTheDocument(),
      )
      // By label, so a radio that lost its label would not pass for one.
      expect(
        screen.getByLabelText('Áfrýjunarleyfi til Hæstaréttar', {
          selector: requestOf('undecided_defendant_id'),
        }),
      ).not.toBeChecked()
      expect(
        screen.getByLabelText('Una Landsréttardómi', {
          selector: acceptOf('decided_defendant_id'),
        }),
      ).toBeChecked()
      expect(
        container.querySelector(acceptOf('dismissed_defendant_id')),
      ).not.toBeInTheDocument()
    })

    it('shows the prosecution deadline on the court of appeals verdict for each of them', async () => {
      renderCase(returnedCase())

      expect(
        await screen.findAllByText(
          `• Áfrýjunarfrestur ákæruvalds: ${formatDate(deadlineDate)}`,
        ),
      ).toHaveLength(2)
      expect(screen.getAllByText('Dómur Landsréttar')).toHaveLength(2)
    })

    // The lines the public prosecution office reads on its own card, here
    // only to be read.
    describe('the service of the court of appeals verdict', () => {
      const sentToServiceDate = new Date(2026, 4, 17, 13, 31).toISOString()

      const caseWithAppealVerdict = (
        appealVerdict: Partial<AppealVerdict> = {},
      ) => {
        const theCase = returnedCase()

        return returnedCase({
          defendants: theCase.defendants?.map((defendant) =>
            defendant.id === 'undecided_defendant_id'
              ? {
                  ...defendant,
                  appealVerdicts: [
                    {
                      id: 'appeal_verdict_id',
                      defendantId: defendant.id,
                      serviceRequirement: ServiceRequirement.REQUIRED,
                      serviceDecisionConfirmedDate: sentToServiceDate,
                      sentToServiceDate,
                      externalPoliceDocumentId: 'police_document_id',
                      ...appealVerdict,
                    },
                  ],
                }
              : defendant,
          ),
        })
      }

      it('shows the service decision on the card of the defendant it is about', async () => {
        renderCase(caseWithAppealVerdict())

        const serviceDecision = await screen.findByText(
          '• Birta skal dómfellda dóminn',
        )
        // Above the prosecution's deadline: what is to happen to the verdict
        // is read before the time left to act on it. The first deadline in
        // the document belongs to the defendant before this one.
        const deadlines = screen.getAllByText(
          `• Áfrýjunarfrestur ákæruvalds: ${formatDate(deadlineDate)}`,
        )

        expect(deadlines).toHaveLength(2)
        expect(
          serviceDecision.compareDocumentPosition(deadlines[1]) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(screen.queryByText(/Dómur birtur/)).not.toBeInTheDocument()
        expect(screen.queryByText(/Afstaða dómfellda/)).not.toBeInTheDocument()
      })

      it('shows when the verdict was served and the stance the defendant took', async () => {
        renderCase(
          caseWithAppealVerdict({
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
            serviceDate: new Date(2026, 4, 20, 10, 0).toISOString(),
            appealDecision: VerdictAppealDecision.POSTPONE,
          }),
        )

        expect(
          await screen.findByText('• Dómur birtur 20.05.2026'),
        ).toBeInTheDocument()
        expect(
          screen.getByText('• Afstaða dómfellda: Tekur áfrýjunarfrest'),
        ).toBeInTheDocument()
      })

      it('reports that the verdict is in the service process', async () => {
        renderCase(caseWithAppealVerdict())

        expect(
          await screen.findByText(
            'Dómur Landsréttar í birtingarferli - Undecided Defendant',
          ),
        ).toBeInTheDocument()
        expect(
          screen.getByText('Sent í birtingu 17.05.2026 kl. 13:31'),
        ).toBeInTheDocument()
      })

      it('reports that the verdict has been served', async () => {
        renderCase(
          caseWithAppealVerdict({
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
            serviceDate: new Date(2026, 4, 20, 10, 0).toISOString(),
          }),
        )

        expect(
          await screen.findByText(
            'Dómur Landsréttar birtur - Undecided Defendant',
          ),
        ).toBeInTheDocument()
        expect(
          screen.queryByText(/Dómur Landsréttar í birtingarferli/),
        ).not.toBeInTheDocument()
      })

      it('has no banner for a verdict that is not being served', async () => {
        renderCase(returnedCase())

        await screen.findAllByText('Dómur Landsréttar')
        expect(
          screen.queryByText(/Dómur Landsréttar í birtingarferli/),
        ).not.toBeInTheDocument()
      })

      // Enforcement is the office's to act on, from its own page.
      it('offers no menu on the card', async () => {
        renderCase(caseWithAppealVerdict())

        await screen.findAllByText('Dómur Landsréttar')
        expect(screen.queryByLabelText(/Valmynd fyrir/)).not.toBeInTheDocument()
        expect(
          screen.queryByText('Senda til fullnustu'),
        ).not.toBeInTheDocument()
      })

      it('shows none of it while the feature is off', async () => {
        renderCase(caseWithAppealVerdict(), appealProsecutorUser, [])

        await screen.findAllByText('Máli lokið')
        expect(
          screen.queryByText(/Dómur Landsréttar í birtingarferli/),
        ).not.toBeInTheDocument()
        expect(
          screen.queryByText('• Birta skal dómfellda dóminn'),
        ).not.toBeInTheDocument()
      })
    })

    // The heading and the info card are about the court of appeals verdict
    // while it is being decided on.
    describe('what the page says of the district court round', () => {
      const districtRulingDate = '2026-03-23T12:00:00.000Z'
      const caseSentToCourtDate = '2026-01-12T12:00:00.000Z'

      const caseWithBothRounds = (theCase: Partial<WorkingCase> = {}) => {
        const base = returnedCase()

        return returnedCase({
          rulingDate: districtRulingDate,
          caseSentToCourtDate,
          verdictAppealCase: {
            ...base.verdictAppealCase,
            id: 'verdict_appeal_case_id',
            appealType: AppealCaseType.VERDICT,
            appealCaseNumber: 'L-300/2026',
            appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
            appealAssistant: { id: 'assistant_id', name: 'Loki Lokason' },
          },
          defendants: base.defendants?.map((defendant) =>
            defendant.id === 'decided_defendant_id'
              ? {
                  ...defendant,
                  verdict: {
                    ...defendant.verdict,
                    id: 'verdict_id',
                    serviceRequirement: ServiceRequirement.REQUIRED,
                  },
                }
              : defendant,
          ),
          ...theCase,
        })
      }

      it('dates the court of appeals verdict under the case number', async () => {
        renderCase(caseWithBothRounds())

        expect(
          await screen.findByText(
            `Dómsuppkvaðning ${formatDate(appealRulingDate, 'PPP')}`,
          ),
        ).toBeInTheDocument()
        expect(
          screen.queryByText('Máli lokið 23. mars 2026'),
        ).not.toBeInTheDocument()
      })

      it('leaves the issue date, the appeal outcome and the district court verdict service off the info card', async () => {
        renderCase(caseWithBothRounds())

        // The people of the court of appeals stay.
        expect(await screen.findByText('L-300/2026')).toBeInTheDocument()
        expect(screen.getByText('Loki Lokason')).toBeInTheDocument()
        expect(screen.queryByText('Útgáfudagur')).not.toBeInTheDocument()
        expect(screen.queryByText('Lyktir')).not.toBeInTheDocument()
        expect(screen.queryByText('Dagsetning lykta')).not.toBeInTheDocument()
        expect(
          screen.queryByText('Dómur birtur 16. september 2020'),
        ).not.toBeInTheDocument()
      })

      // The page of a case whose court of appeals round is not shown here is
      // left as it was.
      it('keeps all of it while the feature is off', async () => {
        renderCase(caseWithBothRounds(), appealProsecutorUser, [])

        expect(
          await screen.findByText('Máli lokið 23. mars 2026'),
        ).toBeInTheDocument()
        expect(screen.queryByText(/Dómsuppkvaðning/)).not.toBeInTheDocument()
        expect(screen.getByText('Útgáfudagur')).toBeInTheDocument()
        expect(screen.getByText('Lyktir')).toBeInTheDocument()
        expect(screen.getByText('Dagsetning lykta')).toBeInTheDocument()
        expect(
          screen.getByText('Dómur birtur 16. september 2020'),
        ).toBeInTheDocument()
      })

      it('keeps all of it while the verdict appeal is not completed', async () => {
        const theCase = caseWithBothRounds()

        renderCase({
          ...theCase,
          verdictAppealCase: {
            ...theCase.verdictAppealCase,
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
          },
        })

        expect(
          await screen.findByText('Máli lokið 23. mars 2026'),
        ).toBeInTheDocument()
        expect(screen.queryByText(/Dómsuppkvaðning/)).not.toBeInTheDocument()
        expect(screen.getByText('Útgáfudagur')).toBeInTheDocument()
        expect(
          screen.getByText('Dómur birtur 16. september 2020'),
        ).toBeInTheDocument()
      })
    })

    describe('the deadline under the decision heading', () => {
      it('says when the time to appeal runs out', async () => {
        renderCase(returnedCase())

        expect(
          await screen.findByText(
            `Frestur til að áfrýja dómi rennur út ${formatDate(deadlineDate)}`,
          ),
        ).toBeInTheDocument()
      })

      // Built from the clock: 29 days back is past the window whenever this
      // runs.
      it('says when it ran out once it is past', async () => {
        const pastRulingDate = new Date(
          Date.now() - 29 * 24 * 60 * 60 * 1000,
        ).toISOString()

        renderCase(
          returnedCase({
            verdictAppealCase: {
              id: 'verdict_appeal_case_id',
              appealState: AppealCaseState.COMPLETED,
              appealRulingDate: pastRulingDate,
              appealEventLogs: appellantEvents,
            },
          }),
        )

        expect(
          await screen.findByText(
            `Frestur til að áfrýja dómi rann út ${formatDate(
              getIndictmentAppealDeadline({
                baseDate: new Date(pastRulingDate),
              }).deadlineDate,
            )}`,
          ),
        ).toBeInTheDocument()
      })

      it('says nothing before the court of appeals has dated its verdict', async () => {
        renderCase(
          returnedCase({
            verdictAppealCase: {
              id: 'verdict_appeal_case_id',
              appealState: AppealCaseState.COMPLETED,
              appealEventLogs: appellantEvents,
            },
          }),
        )

        await screen.findByText('Ákvörðun um áfrýjun')
        expect(
          screen.queryByText(/Frestur til að áfrýja dómi/),
        ).not.toBeInTheDocument()
      })
    })

    // What the page shows of the district court round steps aside, also for a
    // user who reviewed the district court verdict as well.
    it('replaces the district court review, penalties note and verdict service', async () => {
      const { container } = renderCase(
        returnedCase({ indictmentReviewer: { id: appealProsecutorUser.id } }),
      )

      await waitFor(() =>
        expect(
          container.querySelector(acceptOf('undecided_defendant_id')),
        ).toBeInTheDocument(),
      )
      expect(
        container.querySelector('#review-option-appeal-undecided_defendant_id'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýja héraðsdómi til Landsréttar'),
      ).not.toBeInTheDocument()
      expect(
        container.querySelector('[name="penalties"]'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText('Dómur birtur - Decided Defendant'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýjunarfrestur dómfellda', { exact: false }),
      ).not.toBeInTheDocument()
      expect(screen.getByText('Skjöl héraðsdóms')).toBeInTheDocument()
    })

    // The page is about what the court of appeals issued, in the heading and
    // in the tag beside it, for every prosecutor at the office who reads it.
    it.each([
      ['the appeal prosecutor', appealProsecutorUser],
      ['another prosecutor', reviewerUser],
    ])(
      'heads the page with the court of appeals verdict for %s',
      async (_, user) => {
        renderCase(returnedCase(), user)

        const heading = await screen.findByRole('heading', {
          level: 1,
          name: 'Dómur',
        })

        // The tag is the heading's sibling, saying the same.
        expect(heading.parentElement?.parentElement).toHaveTextContent(
          /^DómurDómur$/,
        )
        expect(
          screen.queryByRole('heading', { level: 1, name: 'Máli lokið' }),
        ).not.toBeInTheDocument()
      },
    )

    // The divider closes the collapsed district court documents off from the
    // decision below them. It has no text or role of its own, so it is found
    // as what follows the accordion's content: the content ends the accordion
    // when there is no divider.
    it('draws a divider under the district court documents', async () => {
      renderCase(returnedCase())

      const decisionSection = (
        await screen.findByRole('heading', { name: 'Ákvörðun um áfrýjun' })
      ).closest('section')
      const accordion = decisionSection?.previousElementSibling

      expect(accordion).toHaveTextContent('Skjöl héraðsdóms')
      expect(accordion?.lastElementChild).not.toHaveTextContent(
        'Skjöl héraðsdóms',
      )
      expect(accordion?.lastElementChild?.textContent).toBe('')
    })

    it('words the review of a ruling of the court of appeals as one', async () => {
      renderCase(
        returnedCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.COMPLETED,
            appealRulingType: AppealRulingType.RULING,
            appealRulingDate,
            appealEventLogs: appellantEvents,
          },
        }),
      )

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Úrskurður' }),
      ).toBeInTheDocument()
      expect(screen.getAllByText('Úrskurður')).toHaveLength(2)
      // A ruling is appealed or accepted like a penalty decision, within
      // three days of the ruling.
      expect(screen.getAllByText('Úrskurður Landsréttar')).not.toHaveLength(0)
      expect(
        screen.getByRole('heading', { name: 'Ákvörðun um kæru' }),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `Frestur til að kæra úrskurð rennur út ${formatDate(
            getIndictmentAppealDeadline({
              baseDate: new Date(appealRulingDate),
              isFine: true,
            }).deadlineDate,
          )}`,
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByLabelText('Kæra til Hæstaréttar', {
          selector: requestOf('undecided_defendant_id'),
        }),
      ).toBeInTheDocument()
      expect(screen.getAllByLabelText('Una úrskurði')).not.toHaveLength(0)
    })

    it('saves only the decisions that changed and leaves the page', async () => {
      renderCase(returnedCase())

      const button = await screen.findByRole('button', {
        name: 'Ljúka yfirlestri',
      })
      expect(button).toBeDisabled()

      await userEvent.click(
        screen.getByLabelText('Áfrýjunarleyfi til Hæstaréttar', {
          selector: requestOf('undecided_defendant_id'),
        }),
      )
      await userEvent.click(button)

      expect(await screen.findAllByText('Staðfesta ákvörðun')).toHaveLength(1)
      expect(
        screen.getByText('Undecided Defendant:', { exact: false }),
      ).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Staðfesta' }))

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockUpdateDefendants).toHaveBeenCalledWith('test_id', [
        {
          defendantId: 'undecided_defendant_id',
          appealVerdictReviewDecision:
            AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
        },
      ])
      await waitFor(() => expect(mockPush).toHaveBeenCalled())
    })

    it('spells the decision out in the words of the radio when confirming', async () => {
      renderCase(returnedCase())

      await userEvent.click(
        await screen.findByLabelText('Una Landsréttardómi', {
          selector: acceptOf('undecided_defendant_id'),
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )

      const confirmation = (
        await screen.findByText('Undecided Defendant:', { exact: false })
      ).closest('p')

      expect(confirmation).toHaveTextContent(
        'Undecided Defendant: Una Landsréttardómi',
      )
      expect(screen.queryByText(/Una dómi Landsréttar/)).not.toBeInTheDocument()
    })

    it('stays on the page when the save fails', async () => {
      mockUpdateDefendants.mockResolvedValue(false)
      renderCase(returnedCase())

      await userEvent.click(
        await screen.findByLabelText('Una Landsréttardómi', {
          selector: acceptOf('undecided_defendant_id'),
        }),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
      )
      await userEvent.click(screen.getByRole('button', { name: 'Staðfesta' }))

      await waitFor(() => expect(mockUpdateDefendants).toHaveBeenCalledTimes(1))
      expect(mockPush).not.toHaveBeenCalled()
    })

    // The page can stay mounted while the case changes, as when going back
    // and forth in history. The decisions one case loaded with must not pass
    // for the next one's, or its saved decisions would read as changes.
    it('does not measure a case against the decisions of the one before it', async () => {
      const decidedCase = returnedCase({
        id: 'another_case_id',
        defendants: [
          {
            id: 'undecided_defendant_id',
            name: 'Undecided Defendant',
            appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
          },
        ],
      })

      const SwitchingFormContext: FC<PropsWithChildren> = ({ children }) => {
        const [workingCase, setWorkingCase] = useState<WorkingCase>(
          returnedCase(),
        )

        return (
          <FormContext.Provider
            value={{
              workingCase,
              setWorkingCase,
              isLoadingWorkingCase: false,
              caseNotFound: false,
              isCaseUpToDate: true,
              refreshCase: jest.fn(),
              getCase: jest.fn(),
              isCreating: false,
            }}
          >
            <button onClick={() => setWorkingCase(decidedCase)}>
              switch case
            </button>
            {children}
          </FormContext.Provider>
        )
      }

      render(
        <MockedProvider
          mocks={[
            ...mockCaseTableMembershipQuery('test_id'),
            ...mockCaseTableMembershipQuery('another_case_id'),
          ]}
          addTypename={false}
        >
          <FeatureContext.Provider
            value={{ features: [Feature.INDICTMENT_APPEAL], isLoading: false }}
          >
            <UserContext.Provider value={{ user: appealProsecutorUser }}>
              <IntlProviderWrapper>
                <SwitchingFormContext>
                  <IndictmentOverview />
                  <div id="modal" />
                </SwitchingFormContext>
              </IntlProviderWrapper>
            </UserContext.Provider>
          </FeatureContext.Provider>
        </MockedProvider>,
      )

      await screen.findByRole('button', { name: 'Ljúka yfirlestri' })
      await userEvent.click(screen.getByRole('button', { name: 'switch case' }))

      expect(
        await screen.findByRole('button', { name: 'Breyta ákvörðun' }),
      ).toBeDisabled()
    })

    // A case can carry a ruling appeal as well: a dismissal repealed on
    // appeal goes back to the district court and may end in a judgment that
    // is appealed in turn. The card must describe the verdict appeal then.
    it('describes the verdict appeal on the info card when the case also has a ruling appeal', async () => {
      renderCase(
        returnedCase({
          appealCase: {
            id: 'ruling_appeal_case_id',
            appealType: AppealCaseType.RULING,
            appealState: AppealCaseState.COMPLETED,
            appealCaseNumber: '111/2025',
          },
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealType: AppealCaseType.VERDICT,
            appealState: AppealCaseState.COMPLETED,
            appealCaseNumber: '555/2026',
            appealRulingDate,
            appealEventLogs: appellantEvents,
          },
        }),
      )

      expect(await screen.findByText('555/2026')).toBeInTheDocument()
      expect(screen.queryByText('111/2025')).not.toBeInTheDocument()
      expect(screen.getByText('Saksóknari')).toBeInTheDocument()
      expect(screen.getByText('Appeal Prosecutor')).toBeInTheDocument()
    })

    it('offers to change a review that was already finished', async () => {
      renderCase(
        returnedCase({
          defendants: [
            {
              id: 'decided_defendant_id',
              name: 'Decided Defendant',
              appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
            },
          ],
        }),
      )

      expect(
        await screen.findByRole('button', { name: 'Breyta ákvörðun' }),
      ).toBeDisabled()
    })

    // "Not loaded yet" reads as hidden, so until the features are known the
    // page shows neither round rather than the district court's by mistake.
    // That holds for every prosecutor at the office, not only the one who
    // argued the appeal.
    it.each([
      ['the appeal prosecutor', appealProsecutorUser],
      ['another prosecutor', reviewerUser],
    ])(
      'waits for the features before choosing a round for %s',
      async (_, user) => {
        const { container } = render(
          <MockedProvider
            mocks={[...mockCaseTableMembershipQuery('test_id')]}
            addTypename={false}
          >
            <FeatureContext.Provider value={{ features: [], isLoading: true }}>
              <UserContext.Provider value={{ user }}>
                <IntlProviderWrapper>
                  <StatefulFormContext initialCase={returnedCase()}>
                    <IndictmentOverview />
                  </StatefulFormContext>
                </IntlProviderWrapper>
              </UserContext.Provider>
            </FeatureContext.Provider>
          </MockedProvider>,
        )

        expect(
          screen.queryByRole('heading', { level: 1, name: 'Máli lokið' }),
        ).not.toBeInTheDocument()
        expect(
          container.querySelector('[name="penalties"]'),
        ).not.toBeInTheDocument()
      },
    )

    // Another prosecutor at the office - the district court reviewer who did
    // not argue the appeal among them - reads the court of appeals round as
    // the appeal prosecutor does, and decides nothing on it.
    it.each([
      ['another prosecutor', returnedCase()],
      [
        'the district court reviewer',
        returnedCase({ indictmentReviewer: { id: reviewerUser.id } }),
      ],
    ])(
      'shows %s the court of appeals verdict without the decision',
      async (_, theCase) => {
        const { container } = renderCase(theCase, reviewerUser)

        expect(await screen.findAllByText('Dómur Landsréttar')).toHaveLength(2)
        expect(screen.getByText('Skjöl héraðsdóms')).toBeInTheDocument()
        expect(
          screen.queryByText('Ákvörðun um áfrýjun'),
        ).not.toBeInTheDocument()
        expect(
          container.querySelector(acceptOf('undecided_defendant_id')),
        ).not.toBeInTheDocument()
        expect(
          screen.queryByRole('button', { name: 'Ljúka yfirlestri' }),
        ).not.toBeInTheDocument()
        expect(
          screen.queryByRole('button', { name: 'Breyta ákvörðun' }),
        ).not.toBeInTheDocument()
        // Nor is the district court round left on the page in its place.
        expect(
          container.querySelector(
            '#review-option-appeal-undecided_defendant_id',
          ),
        ).not.toBeInTheDocument()
        expect(
          container.querySelector('[name="penalties"]'),
        ).not.toBeInTheDocument()
      },
    )

    // A co-defendant who neither appealed nor was appealed against has no
    // court of appeals verdict. The district court verdict still counts for
    // them, so the two rounds can meet on one page.
    describe('a co-defendant the appeal did not concern', () => {
      const withCoDefendant = (
        indictmentReviewDecision: IndictmentCaseReviewDecision | null,
        theCase: Partial<WorkingCase> = {},
      ) => {
        const base = returnedCase(theCase)

        return {
          ...base,
          defendants: [
            ...(base.defendants ?? []),
            {
              id: 'co_defendant_id',
              name: 'Co Defendant',
              indictmentReviewDecision,
            },
          ],
        }
      }

      it('is not decided on by the prosecutor who argued the appeal, and does not hold the others up', async () => {
        const { container } = renderCase(
          withCoDefendant(IndictmentCaseReviewDecision.ACCEPT),
        )

        await waitFor(() =>
          expect(
            container.querySelector(acceptOf('undecided_defendant_id')),
          ).toBeInTheDocument(),
        )
        expect(
          container.querySelector(acceptOf('co_defendant_id')),
        ).not.toBeInTheDocument()
        // Nor is the district court round theirs: they did not review it.
        expect(
          container.querySelector('#review-option-accept-co_defendant_id'),
        ).not.toBeInTheDocument()

        await userEvent.click(
          screen.getByLabelText('Una Landsréttardómi', {
            selector: acceptOf('undecided_defendant_id'),
          }),
        )

        expect(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        ).not.toBeDisabled()
      })

      it('is still decided on by the reviewer of the district court verdict, who can only accept it', async () => {
        const { container } = renderCase(
          withCoDefendant(null, {
            indictmentReviewer: { id: reviewerUser.id },
          }),
          reviewerUser,
        )

        await waitFor(() =>
          expect(
            container.querySelector('#review-option-accept-co_defendant_id'),
          ).not.toBeDisabled(),
        )
        expect(
          container.querySelector('#review-option-appeal-co_defendant_id'),
        ).toBeDisabled()
        // The district court round is over for the defendants the court of
        // appeals verdict counts for.
        expect(
          container.querySelector(
            '#review-option-appeal-undecided_defendant_id',
          ),
        ).not.toBeInTheDocument()
        // And the court of appeals verdict is not this user's to decide on.
        expect(
          container.querySelector(acceptOf('undecided_defendant_id')),
        ).not.toBeInTheDocument()

        await userEvent.click(
          screen.getByLabelText('Una héraðsdómi', {
            selector: '#review-option-accept-co_defendant_id',
          }),
        )
        await userEvent.click(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        )
        await userEvent.click(
          await screen.findByRole('button', { name: 'Staðfesta' }),
        )

        await waitFor(() =>
          expect(mockUpdateDefendants).toHaveBeenCalledWith('test_id', [
            {
              defendantId: 'co_defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
            },
          ]),
        )
      })

      // The reviewer of the district court verdict often goes on to argue the
      // appeal. Both decisions are then theirs, each confirmed on its own and
      // named for its verdict.
      it('gives a reviewer who argued the appeal both decisions, each with its own confirmation', async () => {
        renderCase(
          withCoDefendant(null, {
            indictmentReviewer: { id: appealProsecutorUser.id },
          }),
        )

        expect(
          await screen.findByText('Ákvörðun um áfrýjun héraðsdóms'),
        ).toBeInTheDocument()
        expect(screen.getByText('Ákvörðun um áfrýjun')).toBeInTheDocument()

        await userEvent.click(
          screen.getByLabelText('Una héraðsdómi', {
            selector: '#review-option-accept-co_defendant_id',
          }),
        )

        // The court of appeals verdict is still undecided for one defendant.
        expect(
          screen.getByRole('button', { name: 'Ljúka yfirlestri' }),
        ).toBeDisabled()

        await userEvent.click(
          screen.getByRole('button', { name: 'Ljúka yfirlestri héraðsdóms' }),
        )
        await userEvent.click(
          await screen.findByRole('button', { name: 'Staðfesta' }),
        )

        await waitFor(() =>
          expect(mockUpdateDefendants).toHaveBeenCalledWith('test_id', [
            {
              defendantId: 'co_defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
            },
          ]),
        )
      })
    })

    // Until the court of appeals completes the appeal, and only where verdict
    // appeals are switched on, the page is the district court round's.
    it.each([
      [
        'an appeal the court has not completed',
        returnedCase({
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.READY_TO_COMPLETE,
            appealEventLogs: appellantEvents,
          },
        }),
        appealProsecutorUser,
        undefined,
      ],
      ['the feature hidden', returnedCase(), appealProsecutorUser, []],
    ] as [string, WorkingCase, User, Feature[] | undefined][])(
      'does not offer the decision to %s',
      async (_, theCase, user, features) => {
        const { container } = renderCase(theCase, user, features)

        await screen.findByRole('heading', { level: 1, name: 'Máli lokið' })
        expect(
          container.querySelector(acceptOf('undecided_defendant_id')),
        ).not.toBeInTheDocument()
        expect(screen.queryByText('Skjöl héraðsdóms')).not.toBeInTheDocument()
        expect(
          screen.queryByRole('button', { name: 'Ljúka yfirlestri' }),
        ).not.toBeInTheDocument()
        // And nothing of the district court round is taken from them.
        expect(
          container.querySelector('[name="penalties"]'),
        ).toBeInTheDocument()
        expect(
          screen.getByText('Dómur birtur - Decided Defendant'),
        ).toBeInTheDocument()
      },
    )
  })

  // Every prosecutor at the public prosecutor's office follows a verdict
  // appeal on this page from the moment it is made - never on the office's
  // own page. Until the court of appeals rules, the page is the district court
  // round, with the appeal's progress added to it.
  describe('following a verdict appeal under way', () => {
    const otherProsecutor: User = { ...reviewerUser, id: 'other_prosecutor_id' }

    const appealedCase = (): WorkingCase => ({
      ...mockCase(CaseType.INDICTMENT),
      state: CaseState.COMPLETED,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      indictmentReviewer: { id: reviewerUser.id },
      rulingDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      indictmentAppealDeadline: new Date(
        Date.now() + 26 * 24 * 60 * 60 * 1000,
      ).toISOString(),
      defendants: [
        {
          id: 'defendant_id',
          name: 'Gervi Gervason',
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          verdict: {
            id: 'verdict_id',
            appealDecision: VerdictAppealDecision.ACCEPT,
          },
        },
      ],
      verdictAppealCase: {
        id: 'verdict_appeal_case_id',
        appealState: AppealCaseState.RECEIVED,
        appealType: AppealCaseType.VERDICT,
        appealEventLogs: [],
        appealSummonses: [
          {
            id: 'summons_id',
            created: '2026-11-02T10:00:00.000Z',
            services: [
              {
                id: 'summons_service_id',
                defendantId: 'defendant_id',
                sentToServiceDate: '2026-11-02T12:00:00.000Z',
                serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
                serviceDate: '2026-11-03T10:00:00.000Z',
              },
            ],
          },
        ],
      },
    })

    const renderCase = (
      theCase: WorkingCase,
      user: User,
      features: Feature[] = [Feature.INDICTMENT_APPEAL],
    ) =>
      render(
        <MockedProvider
          mocks={[...mockCaseTableMembershipQuery('test_id')]}
          addTypename={false}
        >
          <FeatureContext.Provider value={{ features, isLoading: false }}>
            <UserContext.Provider value={{ user }}>
              <IntlProviderWrapper>
                <StatefulFormContext initialCase={theCase}>
                  <IndictmentOverview />
                  <div id="modal" />
                </StatefulFormContext>
              </IntlProviderWrapper>
            </UserContext.Provider>
          </FeatureContext.Provider>
        </MockedProvider>,
      )

    it('shows another prosecutor the appeal under way', async () => {
      const { container } = renderCase(appealedCase(), otherProsecutor)

      expect(await screen.findByText('Áfrýjunarferli')).toBeInTheDocument()
      expect(
        screen.getByText('Áfrýjunarstefna birt – Gervi Gervason'),
      ).toBeInTheDocument()
      // The verdict cards of the district court round are theirs to read...
      expect(
        screen.getByRole('heading', { name: 'Gervi Gervason' }),
      ).toBeInTheDocument()
      // ...the decision under them is the reviewer's.
      expect(
        container.querySelector('#review-option-appeal-defendant_id'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', {
          name: /Ljúka yfirlestri|Breyta ákvörðun/,
        }),
      ).not.toBeInTheDocument()
      // Nor is anything of the court of appeals verdict there yet.
      expect(screen.queryByText('Dómur Landsréttar')).not.toBeInTheDocument()
      expect(container.querySelector('[name="penalties"]')).toBeInTheDocument()
    })

    it('shows no appeal progress while the feature is off', async () => {
      renderCase(appealedCase(), otherProsecutor, [])

      await screen.findByRole('heading', { level: 1, name: 'Máli lokið' })
      expect(screen.queryByText('Áfrýjunarferli')).not.toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýjunarstefna birt – Gervi Gervason'),
      ).not.toBeInTheDocument()
    })
  })
})
