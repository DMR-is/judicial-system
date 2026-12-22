import type { FetchResult } from '@apollo/client'
import { ApolloLink, Observable } from '@apollo/client'
import type { MockedResponse } from '@apollo/client/testing'
import { MockedProvider } from '@apollo/client/testing'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { formatDate } from '@judicial/judicial-system/formatters'
import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components'
import {
  AppealCaseState,
  AppealCourtSessionType,
  AppealEventType,
  AppealRulingType,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  ServiceRequirement,
  ServiceStatus,
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { LimitedAccessAcceptVerdictDocument } from '@judicial/judicial-system-web/src/utils/hooks/useVerdict/limitedAccessAcceptVerdict.generated'
import { mockCase } from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import IndictmentOverview from './IndictmentOverview'

const mockRouterPush = jest.fn()

jest.mock('next/router', () => ({
  __esModule: true,
  default: { push: (...args: unknown[]) => mockRouterPush(...args) },
  useRouter() {
    return {
      pathname: '',
      push: mockRouterPush,
    }
  },
}))

window.scrollTo = jest.fn()

const defenderNationalId = '1111111111'

interface CompletedCaseOptions {
  // Both defenders confirmed, as they are once a case has been tried.
  defendersConfirmed?: boolean
  ownClientAppealDate?: string
  verdictAppealCase?: WorkingCase['verdictAppealCase']
  // The public prosecution office has not yet decided whether the first
  // defendant's verdict must be served.
  ownClientServiceUndecided?: boolean
}

const completedCase = (
  indictmentRulingDecision: CaseIndictmentRulingDecision,
  {
    defendersConfirmed = false,
    ownClientAppealDate,
    verdictAppealCase,
    ownClientServiceUndecided = false,
  }: CompletedCaseOptions = {},
): WorkingCase => ({
  ...mockCase(CaseType.INDICTMENT),
  state: CaseState.COMPLETED,
  indictmentRulingDecision,
  verdictAppealCase,
  defendants: [
    {
      id: 'own_client_id',
      created: '2020-09-16T19:50:08.033Z',
      modified: '2020-09-16T19:51:39.466Z',
      caseId: 'test_id',
      name: 'Eigin sakborningur',
      defenderNationalId,
      isDefenderChoiceConfirmed: defendersConfirmed,
      verdict: ownClientServiceUndecided
        ? { id: 'own_client_verdict_id' }
        : {
            id: 'own_client_verdict_id',
            serviceRequirement: ServiceRequirement.REQUIRED,
            serviceDate: '2026-06-01T13:31:00.000Z',
            appealDecision: VerdictAppealDecision.POSTPONE,
            appealDate: ownClientAppealDate,
          },
    },
    {
      id: 'other_client_id',
      created: '2020-09-16T19:50:08.033Z',
      modified: '2020-09-16T19:51:39.466Z',
      caseId: 'test_id',
      name: 'Annar sakborningur',
      defenderNationalId: '2222222222',
      isDefenderChoiceConfirmed: defendersConfirmed,
      verdict: {
        id: 'other_client_verdict_id',
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceDate: '2026-06-02T13:31:00.000Z',
        appealDecision: VerdictAppealDecision.ACCEPT,
      },
    },
  ],
})

// A link that answers nothing until the test settles a pending operation
// itself, and that tells how often an operation was sent.
const heldLink = () => {
  const sent: {
    name: string
    variables: Record<string, unknown>
    fail: () => void
  }[] = []

  const link = new ApolloLink(
    (operation) =>
      new Observable<FetchResult>((observer) => {
        sent.push({
          name: operation.operationName,
          variables: operation.variables,
          fail: () => observer.error(new Error('Failed')),
        })
      }),
  )

  return {
    link,
    timesSent: (name: string) =>
      sent.filter((operation) => operation.name === name).length,
    variablesSent: (name: string) =>
      sent
        .filter((operation) => operation.name === name)
        .map((operation) => operation.variables),
    fail: (name: string) =>
      sent
        .filter((operation) => operation.name === name)
        .forEach((operation) => operation.fail()),
  }
}

const renderOverview = (
  theCase: WorkingCase,
  features: Feature[] = [],
  mocks: MockedResponse[] = [],
  link?: ApolloLink,
  nationalId = defenderNationalId,
) =>
  render(
    <MockedProvider mocks={mocks} addTypename={false} link={link}>
      <FeatureContext.Provider value={{ features, isLoading: false }}>
        <UserContextWrapper
          userRole={UserRole.DEFENDER}
          nationalId={nationalId}
        >
          <IntlProviderWrapper>
            <FormContextWrapper theCase={theCase}>
              <IndictmentOverview />
            </FormContextWrapper>
          </IntlProviderWrapper>
        </UserContextWrapper>
      </FeatureContext.Provider>
    </MockedProvider>,
  )

// The card's menu button, named for the defendant, when the card has actions.
const menuButtonOf = (card: HTMLElement) =>
  within(card).queryByRole('button', { name: /Valmynd fyrir birtingu dóms/ })

describe('Defender IndictmentOverview', () => {
  beforeEach(() => {
    mockRouterPush.mockClear()
  })

  // Verdict details are shown only for defendants this defender represents.
  it('renders a verdict timeline card only for defendants this defender represents', async () => {
    renderOverview(completedCase(CaseIndictmentRulingDecision.RULING))

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )

    expect(timelineCards).toHaveLength(1)
    expect(
      within(timelineCards[0]).getByText('Eigin sakborningur'),
    ).toBeInTheDocument()
    expect(
      within(timelineCards[0]).getByText('• Dómur birtur 01.06.2026'),
    ).toBeInTheDocument()
  })

  // The confirmed defender of the first defendant, with the feature on, can act
  // on that defendant's verdict and only that one.
  it('offers the appeal action only on the cards of defendants this defender represents', async () => {
    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
      [Feature.INDICTMENT_APPEAL],
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )

    expect(timelineCards).toHaveLength(1)
    expect(menuButtonOf(timelineCards[0])).toBeInTheDocument()
  })

  it('offers no appeal action while the feature is hidden', async () => {
    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )

    expect(menuButtonOf(timelineCards[0])).not.toBeInTheDocument()
  })

  it('offers to appeal or accept a verdict the defendant can still appeal', async () => {
    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
      [Feature.INDICTMENT_APPEAL],
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )
    const menuButton = menuButtonOf(timelineCards[0])

    if (!menuButton) {
      throw new Error('The card has no menu')
    }

    await userEvent.click(menuButton)

    expect(await screen.findByText('Áfrýja dómi')).toBeInTheDocument()
    expect(screen.getByText('Una dómi')).toBeInTheDocument()
  })

  it('accepts the verdict only after the defender confirms', async () => {
    const accept = jest.fn(() => ({
      data: { limitedAccessAcceptVerdict: { defendantId: 'own_client_id' } },
    }))

    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
      [Feature.INDICTMENT_APPEAL],
      [
        {
          request: {
            query: LimitedAccessAcceptVerdictDocument,
            variables: {
              input: { caseId: 'test_id', defendantId: 'own_client_id' },
            },
          },
          result: accept,
        },
      ],
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )
    const menuButton = menuButtonOf(timelineCards[0])

    if (!menuButton) {
      throw new Error('The card has no menu')
    }

    await userEvent.click(menuButton)
    await userEvent.click(await screen.findByText('Una dómi'))

    expect(
      await screen.findByText(
        'Ertu viss um að þú viljir skrá að Eigin sakborningur unir dómi? Ríkissaksóknari fær tilkynningu.',
      ),
    ).toBeInTheDocument()
    expect(accept).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Já, una dómi' }))

    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1))
  })

  it('closes the confirmation on Escape without accepting the verdict', async () => {
    const { link, timesSent } = heldLink()

    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
      [Feature.INDICTMENT_APPEAL],
      [],
      link,
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )
    const menuButton = menuButtonOf(timelineCards[0])

    if (!menuButton) {
      throw new Error('The card has no menu')
    }

    await userEvent.click(menuButton)
    await userEvent.click(await screen.findByText('Una dómi'))
    await screen.findByRole('button', { name: 'Já, una dómi' })

    await userEvent.keyboard('{Escape}')

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Já, una dómi' }),
      ).not.toBeInTheDocument(),
    )
    expect(timesSent('LimitedAccessAcceptVerdict')).toBe(0)
  })

  it('keeps the confirmation open and locked while the verdict is being accepted', async () => {
    const { link, timesSent, fail } = heldLink()

    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
      }),
      [Feature.INDICTMENT_APPEAL],
      [],
      link,
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )
    const menuButton = menuButtonOf(timelineCards[0])

    if (!menuButton) {
      throw new Error('The card has no menu')
    }

    await userEvent.click(menuButton)
    await userEvent.click(await screen.findByText('Una dómi'))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Já, una dómi' }),
    )

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Hætta við' })).toBeDisabled(),
    )
    expect(timesSent('LimitedAccessAcceptVerdict')).toBe(1)

    await userEvent.keyboard('{Escape}')

    // A confirmation that Escape had started closing would stay in the
    // document, disabled, until its exit ended. Only one still open takes the
    // failed answer and gives its buttons back.
    fail('LimitedAccessAcceptVerdict')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Hætta við' })).toBeEnabled(),
    )
    expect(screen.getByRole('button', { name: 'Já, una dómi' })).toBeEnabled()
  })

  // The appeal is the public prosecution office's to withdraw, so the defender
  // asks rather than withdraws.
  describe('an appealed verdict', () => {
    const ownClientAppealed = {
      id: 'appealed_id',
      created: '2026-06-04T13:34:00.000Z',
      eventType: AppealEventType.APPEALED,
      defendantId: 'own_client_id',
      userRole: UserRole.DEFENDER,
    }

    // The test user context does not mark the user as limited access, so the
    // hook sends the event through the operation without that prefix. Which of
    // the two routes carries it is useAppealCase's to decide, not this page's.
    const requestOperation = 'CreateAppealEventLog'

    const appealedCase = (appealEventLogs = [ownClientAppealed]): WorkingCase =>
      completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
        ownClientAppealDate: '2026-06-04T13:34:00.000Z',
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.APPEALED,
          appealEventLogs,
        },
      })

    it('offers to ask for the appeal to be withdrawn, and nothing that withdraws it', async () => {
      renderOverview(appealedCase(), [Feature.INDICTMENT_APPEAL])

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )
      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      expect(
        within(timelineCards[0]).getByText('• Dómfelldi áfrýjaði 04.06.2026'),
      ).toBeInTheDocument()

      await userEvent.click(menuButton)

      expect(
        await screen.findByText('Beiðni um afturköllun áfrýjunar'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Afturkalla áfrýjun')).not.toBeInTheDocument()
    })

    it('sends the request for that defendant once it is confirmed', async () => {
      const { link, timesSent, variablesSent } = heldLink()

      renderOverview(appealedCase(), [Feature.INDICTMENT_APPEAL], [], link)

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )
      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(
        await screen.findByText('Beiðni um afturköllun áfrýjunar'),
      )

      expect(
        await screen.findByText(
          'Viltu senda beiðni um afturköllun fyrir Eigin sakborningur?',
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          'Ríkissaksóknari fær tilkynningu um beiðni um afturköllun áfrýjunar.',
        ),
      ).toBeInTheDocument()
      expect(timesSent(requestOperation)).toBe(0)

      await userEvent.click(screen.getByRole('button', { name: 'Já, senda' }))

      await waitFor(() => expect(timesSent(requestOperation)).toBe(1))
      expect(variablesSent(requestOperation)).toEqual([
        {
          input: expect.objectContaining({
            caseId: 'test_id',
            appealCaseId: 'verdict_appeal_case_id',
            eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
            defendantId: 'own_client_id',
          }),
        },
      ])
    })

    it('sends nothing when the confirmation is cancelled', async () => {
      const { link, timesSent } = heldLink()

      renderOverview(appealedCase(), [Feature.INDICTMENT_APPEAL], [], link)

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )
      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(
        await screen.findByText('Beiðni um afturköllun áfrýjunar'),
      )
      await userEvent.click(
        await screen.findByRole('button', { name: 'Hætta við' }),
      )

      await waitFor(() =>
        expect(
          screen.queryByText(
            'Viltu senda beiðni um afturköllun fyrir Eigin sakborningur?',
          ),
        ).not.toBeInTheDocument(),
      )
      expect(timesSent(requestOperation)).toBe(0)
    })

    it('tells when the request was sent, and does not offer to send it again', async () => {
      renderOverview(
        appealedCase([
          ownClientAppealed,
          {
            id: 'requested_id',
            created: '2026-06-09T09:00:00.000Z',
            eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
            defendantId: 'own_client_id',
            userRole: UserRole.DEFENDER,
          },
        ]),
        [Feature.INDICTMENT_APPEAL],
      )

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )

      expect(
        within(timelineCards[0]).getByText(
          '• Beiðni um afturköllun send 09.06.2026',
        ),
      ).toBeInTheDocument()
      expect(menuButtonOf(timelineCards[0])).not.toBeInTheDocument()
    })
  })

  // The card would have nothing to say until the public prosecution office has
  // decided whether the verdict must be served, so it stays away per defendant.
  it('renders no verdict timeline card when the represented defendant verdict service is undecided', async () => {
    renderOverview(
      completedCase(CaseIndictmentRulingDecision.RULING, {
        ownClientServiceUndecided: true,
      }),
    )

    expect(screen.queryAllByTestId('defenderVerdictTimelineCard')).toHaveLength(
      0,
    )
  })

  it('renders no verdict timeline card when the case did not end in a verdict', async () => {
    renderOverview(completedCase(CaseIndictmentRulingDecision.FINE))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Máli lokið' }),
    ).toBeInTheDocument()
    expect(screen.queryAllByTestId('defenderVerdictTimelineCard')).toHaveLength(
      0,
    )
  })

  it('renders no verdict timeline card while the case is still open', async () => {
    renderOverview({
      ...completedCase(CaseIndictmentRulingDecision.RULING),
      state: CaseState.RECEIVED,
    })

    expect(await screen.findByText('Yfirlit ákæru')).toBeInTheDocument()
    expect(screen.queryAllByTestId('defenderVerdictTimelineCard')).toHaveLength(
      0,
    )
  })

  it('hides defendant verdict service details from non-defendant defence users', async () => {
    const spokespersonNationalId = '3333333333'
    const theCase = completedCase(CaseIndictmentRulingDecision.RULING)
    const defendants =
      theCase.defendants?.map((defendant) => ({
        ...defendant,
        defenderNationalId: '9999999999',
        sentToPrisonAdminDate: '2026-06-03T13:31:00.000Z',
        verdict: defendant.verdict
          ? {
              ...defendant.verdict,
              serviceStatus: VerdictServiceStatus.NOT_APPLICABLE,
            }
          : undefined,
      })) ?? []

    renderOverview(
      {
        ...theCase,
        defendants,
        civilClaimants: [
          {
            id: 'civil_claimant_id',
            name: 'Kröfuhafi',
            hasSpokesperson: true,
            spokespersonIsLawyer: true,
            spokespersonNationalId,
          },
        ],
      },
      [],
      [],
      undefined,
      spokespersonNationalId,
    )

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Máli lokið' }),
    ).toBeInTheDocument()
    expect(screen.queryAllByTestId('defenderVerdictTimelineCard')).toHaveLength(
      0,
    )
    expect(screen.queryByText(/^Dómur birtur - /)).not.toBeInTheDocument()
    expect(screen.queryByText(/Sent til fullnustu/)).not.toBeInTheDocument()
  })

  it('still shows defendant verdict service details when the user is both a spokesperson and a defendant defender', async () => {
    const spokespersonNationalId = defenderNationalId
    const theCase = completedCase(CaseIndictmentRulingDecision.RULING)

    renderOverview(
      {
        ...theCase,
        defendants:
          theCase.defendants?.map((defendant) => ({
            ...defendant,
            sentToPrisonAdminDate: '2026-06-03T13:31:00.000Z',
            verdict: defendant.verdict
              ? {
                  ...defendant.verdict,
                  serviceStatus: VerdictServiceStatus.NOT_APPLICABLE,
                }
              : undefined,
          })) ?? [],
        civilClaimants: [
          {
            id: 'civil_claimant_id',
            name: 'Kröfuhafi',
            hasSpokesperson: true,
            spokespersonIsLawyer: true,
            spokespersonNationalId,
          },
        ],
      },
      [],
      [],
      undefined,
      spokespersonNationalId,
    )

    const timelineCards = await screen.findAllByTestId(
      'defenderVerdictTimelineCard',
    )

    expect(timelineCards).toHaveLength(1)
    expect(
      screen.getByText(/^Dómur birtur - Eigin sakborningur$/),
    ).toBeInTheDocument()
    expect(screen.getAllByText(/Sent til fullnustu/).length).toBeGreaterThan(0)
    expect(
      within(timelineCards[0]).getByText('• Dómur birtur 01.06.2026'),
    ).toBeInTheDocument()
  })

  it('hides Ákæra birt once the case is completed', async () => {
    const closedCase = completedCase(CaseIndictmentRulingDecision.RULING)
    const [defendant] = closedCase.defendants ?? []

    renderOverview({
      ...closedCase,
      defendants: defendant
        ? [
            {
              ...defendant,
              subpoenas: [
                {
                  id: 'subpoena_id',
                  serviceStatus: ServiceStatus.ELECTRONICALLY,
                  serviceDate: '2026-09-01T23:03:00.000Z',
                },
              ],
            },
          ]
        : [],
    })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Máli lokið' }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Ákæra birt/)).not.toBeInTheDocument()
  })

  // Once the court of appeals has called its sessions, they are on the
  // defender's agenda the way a district court session is: every one of them,
  // with its type, date, time and courtroom.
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
      completedCase(CaseIndictmentRulingDecision.RULING, {
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState,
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
      renderOverview(withSessions(AppealCaseState.RECEIVED))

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
      renderOverview(withSessions(AppealCaseState.COMPLETED))

      expect(await screen.findByText('Á dagskrá')).toBeInTheDocument()
      expect(screen.getByText('Aðalmeðferð')).toBeInTheDocument()
      expect(screen.getByText('Undirbúningsþinghald')).toBeInTheDocument()
    })
  })

  describe('verdict appeal statement deadline', () => {
    it('shows the greinargerðarfrest on the defendant’s timeline card', async () => {
      renderOverview(
        completedCase(CaseIndictmentRulingDecision.RULING, {
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            statementDeadlines: [
              {
                id: 'deadline_id',
                defendantId: 'own_client_id',
                deadline: '2026-09-14T00:00:00.000Z',
                isExpired: false,
              },
            ],
          },
        }),
      )

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )

      expect(
        within(timelineCards[0]).getByText(
          '• Frestur til að skila greinargerð er til 14.09.2026',
        ),
      ).toBeInTheDocument()
      expect(screen.queryByText('Dómur áfrýjaður')).not.toBeInTheDocument()
    })

    it('offers the statement action on the card for a confirmed appeal defender', async () => {
      const theCase = completedCase(CaseIndictmentRulingDecision.RULING, {
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            {
              id: 'deadline_id',
              defendantId: 'own_client_id',
              deadline: '2026-09-14T00:00:00.000Z',
              isExpired: false,
            },
          ],
        },
      })
      const [ownClient, ...others] = theCase.defendants ?? []

      renderOverview({
        ...theCase,
        defendants: ownClient
          ? [
              {
                ...ownClient,
                defenderNationalId: '9999999999',
                isAppealDefenderConfirmed: true,
                appealDefenderNationalId: defenderNationalId,
              },
              ...others,
            ]
          : [],
      })

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )
      expect(timelineCards).toHaveLength(1)
      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)

      expect(menuButtonOf(timelineCards[0])).toBeInTheDocument()
      expect(await screen.findByText('Senda greinargerð')).toBeInTheDocument()
      expect(screen.queryByText('Áfrýja dómi')).not.toBeInTheDocument()
      expect(screen.queryByText('Una dómi')).not.toBeInTheDocument()
      expect(screen.queryByText('Dómur áfrýjaður')).not.toBeInTheDocument()
    })

    it('asks for confirmation before sending a statement after the deadline', async () => {
      const theCase = completedCase(CaseIndictmentRulingDecision.RULING, {
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            {
              id: 'deadline_id',
              defendantId: 'own_client_id',
              deadline: '2026-09-14T00:00:00.000Z',
              isExpired: true,
            },
          ],
        },
      })
      const [ownClient, ...others] = theCase.defendants ?? []

      renderOverview({
        ...theCase,
        defendants: ownClient
          ? [
              {
                ...ownClient,
                isAppealDefenderConfirmed: true,
                appealDefenderNationalId: defenderNationalId,
              },
              ...others,
            ]
          : [],
      })

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )

      expect(
        within(timelineCards[0]).getByText(
          '• Frestur til að skila greinargerð rann út 14.09.2026',
        ),
      ).toBeInTheDocument()

      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(await screen.findByText('Senda greinargerð'))

      expect(
        await screen.findByText('Frestur til að skila greinargerð er liðinn'),
      ).toBeInTheDocument()
      expect(mockRouterPush).not.toHaveBeenCalled()

      await userEvent.click(
        screen.getByRole('button', { name: 'Já, senda greinargerð' }),
      )

      expect(mockRouterPush).toHaveBeenCalledWith(
        `/verjandi/akaera/greinargerd/${theCase.id}?defendantId=own_client_id`,
      )
    })

    it('navigates directly to the statement page when the deadline has not expired', async () => {
      const theCase = completedCase(CaseIndictmentRulingDecision.RULING, {
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            {
              id: 'deadline_id',
              defendantId: 'own_client_id',
              deadline: '2026-09-14T00:00:00.000Z',
              isExpired: false,
            },
          ],
        },
      })
      const [ownClient, ...others] = theCase.defendants ?? []

      renderOverview({
        ...theCase,
        defendants: ownClient
          ? [
              {
                ...ownClient,
                isAppealDefenderConfirmed: true,
                appealDefenderNationalId: defenderNationalId,
              },
              ...others,
            ]
          : [],
      })

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )
      const menuButton = menuButtonOf(timelineCards[0])

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(await screen.findByText('Senda greinargerð'))

      expect(
        screen.queryByText('Frestur til að skila greinargerð er liðinn'),
      ).not.toBeInTheDocument()
      expect(mockRouterPush).toHaveBeenCalledWith(
        `/verjandi/akaera/greinargerd/${theCase.id}?defendantId=own_client_id`,
      )
    })

    it('replaces the deadline with the sent date once the statement is filed', async () => {
      renderOverview(
        completedCase(CaseIndictmentRulingDecision.RULING, {
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            statementDeadlines: [
              {
                id: 'deadline_id',
                defendantId: 'own_client_id',
                deadline: '2026-09-14T00:00:00.000Z',
                isExpired: false,
              },
            ],
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-09-10T12:00:00.000Z',
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                defendantId: 'own_client_id',
              },
            ],
          },
        }),
      )

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )

      expect(
        within(timelineCards[0]).getByText('• Greinargerð send 10.09.2026'),
      ).toBeInTheDocument()
      expect(
        within(timelineCards[0]).queryByText(
          /Frestur til að skila greinargerð/,
        ),
      ).not.toBeInTheDocument()
    })

    // District defenders who are not the confirmed appeal defender still keep
    // "Greinargerð send" when a statement was filed on an open appeal, even if
    // the service decision is still missing.
    it('keeps filed-statement status for a district defender without a service decision', async () => {
      renderOverview(
        completedCase(CaseIndictmentRulingDecision.RULING, {
          ownClientServiceUndecided: true,
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-09-10T12:00:00.000Z',
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                defendantId: 'own_client_id',
              },
            ],
          },
        }),
      )

      const timelineCards = await screen.findAllByTestId(
        'defenderVerdictTimelineCard',
      )

      expect(timelineCards).toHaveLength(1)
      expect(
        within(timelineCards[0]).getByText('• Greinargerð send 10.09.2026'),
      ).toBeInTheDocument()
    })
  })

  describe('civil claimant appeal spokesperson', () => {
    const spokespersonNationalId = '3333333333'

    // Two defendants, neither defended by the spokesperson. Only the first has
    // a standing appeal, filed by the defendant.
    const spokespersonCase = ({
      isAppealSpokespersonConfirmed = true,
      deadlineExpired = false,
      hasDeadline = true,
    }: {
      isAppealSpokespersonConfirmed?: boolean
      deadlineExpired?: boolean
      hasDeadline?: boolean
    } = {}): WorkingCase => {
      const theCase = completedCase(CaseIndictmentRulingDecision.RULING, {
        defendersConfirmed: true,
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.RECEIVED,
          appealEventLogs: [
            {
              id: 'defence_appeal',
              defendantId: 'own_client_id',
              eventType: AppealEventType.APPEALED,
              userRole: UserRole.DEFENDER,
              created: '2026-06-04T12:00:00.000Z',
            },
          ],
          statementDeadlines: hasDeadline
            ? [
                {
                  id: 'claimant_deadline',
                  civilClaimantId: 'claimant_id',
                  deadline: '2026-09-14T00:00:00.000Z',
                  isExpired: deadlineExpired,
                },
              ]
            : [],
        },
      })

      return {
        ...theCase,
        defendants: theCase.defendants?.map((defendant) => ({
          ...defendant,
          // What the backend leaves a spokesperson of a defendant's verdict.
          verdict:
            defendant.id === 'own_client_id'
              ? {
                  id: 'own_client_verdict_id',
                  appealDate: '2026-06-04T00:00:00.000Z',
                }
              : undefined,
        })),
        civilClaimants: [
          {
            id: 'claimant_id',
            name: 'Krafa Eitt',
            hasSpokesperson: true,
            isSpokespersonConfirmed: true,
            spokespersonNationalId,
            isAppealSpokespersonConfirmed,
            appealSpokespersonNationalId: isAppealSpokespersonConfirmed
              ? spokespersonNationalId
              : undefined,
          },
        ],
      }
    }

    const spokespersonMenuButtonOf = (card: HTMLElement) =>
      within(card).queryByRole('button', {
        name: /Valmynd fyrir áfrýjun dóms/,
      })

    it('shows who appealed and the claimant’s deadline on the card of each standing appellant', async () => {
      renderOverview(
        spokespersonCase(),
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const cards = await screen.findAllByTestId(
        'spokespersonVerdictTimelineCard',
      )

      expect(cards).toHaveLength(1)
      expect(within(cards[0]).getByText('Eigin sakborningur')).toBeVisible()
      expect(
        within(cards[0]).getByText('• Dómfelldi áfrýjaði 04.06.2026'),
      ).toBeInTheDocument()
      expect(
        within(cards[0]).getByText(
          '• Frestur til að skila greinargerð er til 14.09.2026',
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByTestId('defenderVerdictTimelineCard'),
      ).not.toBeInTheDocument()
    })

    it('shows who appealed on a plain card before the claimant has a deadline', async () => {
      renderOverview(
        spokespersonCase({ hasDeadline: false }),
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const [card] = await screen.findAllByTestId(
        'spokespersonVerdictTimelineCard',
      )

      expect(within(card).getByText('Dómur')).toBeInTheDocument()
      expect(
        within(card).getByText('• Dómfelldi áfrýjaði 04.06.2026'),
      ).toBeInTheDocument()
      expect(
        within(card).queryByText(/Frestur til að skila greinargerð/),
      ).not.toBeInTheDocument()
      expect(spokespersonMenuButtonOf(card)).not.toBeInTheDocument()
    })

    it('sends the spokesperson to the claimant’s statement page', async () => {
      renderOverview(
        spokespersonCase(),
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const [card] = await screen.findAllByTestId(
        'spokespersonVerdictTimelineCard',
      )
      const menuButton = spokespersonMenuButtonOf(card)

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(await screen.findByText('Senda greinargerð'))

      expect(mockRouterPush).toHaveBeenCalledWith(
        expect.stringMatching(/\?civilClaimantId=claimant_id$/),
      )
    })

    it('names each claimant in the menu of a spokesperson for more than one', async () => {
      const theCase = spokespersonCase()

      renderOverview(
        {
          ...theCase,
          verdictAppealCase: theCase.verdictAppealCase && {
            ...theCase.verdictAppealCase,
            statementDeadlines: [
              ...(theCase.verdictAppealCase.statementDeadlines ?? []),
              {
                id: 'second_claimant_deadline',
                civilClaimantId: 'second_claimant_id',
                deadline: '2026-09-21T00:00:00.000Z',
                isExpired: false,
              },
            ],
          },
          civilClaimants: [
            ...(theCase.civilClaimants ?? []),
            {
              id: 'second_claimant_id',
              name: 'Krafa Tvö',
              hasSpokesperson: true,
              isSpokespersonConfirmed: true,
              spokespersonNationalId,
              isAppealSpokespersonConfirmed: true,
              appealSpokespersonNationalId: spokespersonNationalId,
            },
          ],
        },
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const [card] = await screen.findAllByTestId(
        'spokespersonVerdictTimelineCard',
      )
      const menuButton = spokespersonMenuButtonOf(card)

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)

      expect(
        await screen.findByText('Senda greinargerð – Krafa Eitt'),
      ).toBeInTheDocument()

      await userEvent.click(screen.getByText('Senda greinargerð – Krafa Tvö'))

      expect(mockRouterPush).toHaveBeenCalledWith(
        expect.stringMatching(/\?civilClaimantId=second_claimant_id$/),
      )
    })

    it('asks for confirmation before sending a statement after the deadline', async () => {
      renderOverview(
        spokespersonCase({ deadlineExpired: true }),
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const [card] = await screen.findAllByTestId(
        'spokespersonVerdictTimelineCard',
      )
      const menuButton = spokespersonMenuButtonOf(card)

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(await screen.findByText('Senda greinargerð'))

      expect(
        await screen.findByText('Frestur til að skila greinargerð er liðinn'),
      ).toBeInTheDocument()
      expect(mockRouterPush).not.toHaveBeenCalled()

      await userEvent.click(
        screen.getByRole('button', { name: 'Já, senda greinargerð' }),
      )

      expect(mockRouterPush).toHaveBeenCalledWith(
        expect.stringMatching(/\?civilClaimantId=claimant_id$/),
      )
    })

    it('puts the claimant’s statement on the defender card of a lawyer who also defends the appellant', async () => {
      const theCase = spokespersonCase()

      renderOverview(
        {
          ...theCase,
          defendants: theCase.defendants?.map((defendant) =>
            defendant.id === 'own_client_id'
              ? {
                  ...defendant,
                  isAppealDefenderConfirmed: true,
                  appealDefenderNationalId: spokespersonNationalId,
                  // A defender is given the whole verdict.
                  verdict: {
                    id: 'own_client_verdict_id',
                    serviceRequirement: ServiceRequirement.NOT_REQUIRED,
                    appealDate: '2026-06-04T00:00:00.000Z',
                  },
                }
              : defendant,
          ),
        },
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      const [card] = await screen.findAllByTestId('defenderVerdictTimelineCard')

      expect(
        screen.queryByTestId('spokespersonVerdictTimelineCard'),
      ).not.toBeInTheDocument()
      expect(
        within(card).getByText(
          '• Frestur til að skila greinargerð er til 14.09.2026 – Krafa Eitt',
        ),
      ).toBeInTheDocument()

      const menuButton = menuButtonOf(card)

      if (!menuButton) {
        throw new Error('The card has no menu')
      }

      await userEvent.click(menuButton)
      await userEvent.click(
        await screen.findByText('Senda greinargerð – Krafa Eitt'),
      )

      expect(mockRouterPush).toHaveBeenCalledWith(
        expect.stringMatching(/\?civilClaimantId=claimant_id$/),
      )
    })

    it('shows nothing to a spokesperson the court of appeals has not confirmed', async () => {
      renderOverview(
        spokespersonCase({ isAppealSpokespersonConfirmed: false }),
        [],
        [],
        undefined,
        spokespersonNationalId,
      )

      await screen.findByRole('heading', { level: 1, name: 'Máli lokið' })

      expect(
        screen.queryByTestId('spokespersonVerdictTimelineCard'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByTestId('defenderVerdictTimelineCard'),
      ).not.toBeInTheDocument()
    })
  })

  describe('verdict appeal conclusion', () => {
    it('shows Landsréttur’s dómsorð once the verdict appeal is completed', async () => {
      renderOverview(
        completedCase(CaseIndictmentRulingDecision.RULING, {
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.COMPLETED,
            appealConclusion: 'Hinn áfrýjaði dómur skal vera óraskaður.',
          },
        }),
      )

      expect(await screen.findByText('Dómsorð Landsréttar')).toBeInTheDocument()
      expect(
        screen.getByText('Hinn áfrýjaði dómur skal vera óraskaður.'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Dómur áfrýjaður')).not.toBeInTheDocument()
      expect(
        screen.queryByText('Niðurstaða Landsréttar'),
      ).not.toBeInTheDocument()
    })

    it('titles the conclusion úrskurðarorð when Landsréttur ruled by úrskurður', async () => {
      const theCase = completedCase(CaseIndictmentRulingDecision.RULING, {
        verdictAppealCase: {
          id: 'verdict_appeal_case_id',
          appealState: AppealCaseState.COMPLETED,
          appealRulingType: AppealRulingType.RULING,
          appealConclusion: 'Málinu er vísað frá Landsrétti.',
        },
      })

      renderOverview({ ...theCase, appealCase: undefined })

      expect(
        await screen.findByText('Úrskurðarorð Landsréttar'),
      ).toBeInTheDocument()
      expect(
        screen.getByText('Málinu er vísað frá Landsrétti.'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Dómsorð Landsréttar')).not.toBeInTheDocument()
    })

    it('does not show Landsréttur’s dómsorð before the verdict appeal is completed', async () => {
      renderOverview(
        completedCase(CaseIndictmentRulingDecision.RULING, {
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.READY_TO_COMPLETE,
            appealConclusion: 'Hinn áfrýjaði dómur skal vera óraskaður.',
          },
        }),
      )

      await screen.findAllByText('Eigin sakborningur')
      expect(screen.queryByText('Dómsorð Landsréttar')).not.toBeInTheDocument()
      expect(
        screen.queryByText('Hinn áfrýjaði dómur skal vera óraskaður.'),
      ).not.toBeInTheDocument()
    })
  })
})
