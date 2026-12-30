import { MockedProvider } from '@apollo/client/testing'
import { render, screen } from '@testing-library/react'

import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import {
  AppealCaseState,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  mockCase,
  mockCaseTableMembershipQuery,
} from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import Completed from './Completed'

jest.mock('next/router', () => {
  const router = { pathname: '', query: {}, push: jest.fn() }

  return { __esModule: true, default: router, useRouter: () => router }
})

window.scrollTo = jest.fn()

describe('Court Indictments Completed', () => {
  const renderCompleted = (theCase: WorkingCase, features: Feature[] = []) =>
    render(
      <MockedProvider
        mocks={[...mockCaseTableMembershipQuery('test_id')]}
        addTypename={false}
      >
        <FeatureContext.Provider value={{ features, isLoading: false }}>
          <UserContextWrapper userRole={UserRole.DISTRICT_COURT_JUDGE}>
            <IntlProviderWrapper>
              <FormContextWrapper theCase={theCase}>
                <Completed />
              </FormContextWrapper>
            </IntlProviderWrapper>
          </UserContextWrapper>
        </FeatureContext.Provider>
      </MockedProvider>,
    )

  const completedCase: WorkingCase = {
    ...mockCase(CaseType.INDICTMENT),
    state: CaseState.COMPLETED,
    indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
    defendants: [{ id: 'defendant_id', name: 'Gervi Sakborningur' }],
  }

  describe('the concluding words of the court of appeals', () => {
    const conclusion = 'Hinn áfrýjaði dómur skal vera óraskaður.'

    const appealedCase = (appealState: AppealCaseState): WorkingCase => ({
      ...completedCase,
      verdictAppealCase: {
        id: 'verdict_appeal_case_id',
        appealState,
        appealConclusion: conclusion,
      },
    })

    it('shows them once the verdict appeal is completed', async () => {
      renderCompleted(appealedCase(AppealCaseState.COMPLETED))

      expect(await screen.findByText('Dómsorð Landsréttar')).toBeInTheDocument()
      expect(screen.getByText(conclusion)).toBeInTheDocument()
    })

    it('does not show them before the verdict appeal is completed', async () => {
      renderCompleted(appealedCase(AppealCaseState.READY_TO_COMPLETE))

      await screen.findAllByText('Gervi Sakborningur')
      expect(screen.queryByText('Dómsorð Landsréttar')).not.toBeInTheDocument()
      expect(screen.queryByText(conclusion)).not.toBeInTheDocument()
    })
  })

  // When the banner shows is covered in Completed.logic.spec.ts; what is left
  // here is that it reaches the page.
  describe('the request for the files of a verdict appeal', () => {
    it('shows once a summons has been sent', async () => {
      renderCompleted(
        {
          ...completedCase,
          verdictAppealCase: {
            id: 'verdict_appeal_case_id',
            appealState: AppealCaseState.RECEIVED,
            sentAppealSummonses: [
              {
                id: 'summons_id',
                sentToCourtOfAppealsDate: new Date().toISOString(),
              },
            ],
          },
        },
        [Feature.INDICTMENT_APPEAL],
      )

      expect(
        await screen.findByText('Dómi hefur verið áfrýjað til Landsréttar'),
      ).toBeInTheDocument()
    })
  })

  describe('the appeal process section', () => {
    const appealedCase: WorkingCase = {
      ...completedCase,
      verdictAppealCase: {
        id: 'verdict_appeal_case_id',
        appealState: AppealCaseState.RECEIVED,
        sentAppealSummonses: [
          {
            id: 'summons_id',
            sentToCourtOfAppealsDate: new Date().toISOString(),
          },
        ],
      },
    }

    it('shows the district court the appeal process', async () => {
      renderCompleted(appealedCase, [Feature.INDICTMENT_APPEAL])

      expect(
        await screen.findByRole('heading', { name: 'Áfrýjunarferli' }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Bæta við gögnum' }),
      ).toBeInTheDocument()
    })

    it('is hidden while the feature is hidden', async () => {
      renderCompleted(appealedCase)

      await screen.findAllByText('Gervi Sakborningur')
      expect(
        screen.queryByRole('heading', { name: 'Áfrýjunarferli' }),
      ).not.toBeInTheDocument()
    })
  })
})
