import { ApolloClient, ApolloProvider, InMemoryCache } from '@apollo/client'
import { render, screen, waitFor } from '@testing-library/react'

import { UserContext } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseRulingDecision,
  AppealCaseState,
  CaseDecision,
  CaseState,
  CaseType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import Statement from '@judicial/judicial-system-web/src/routes/Shared/AppealToCourtOfAppeals/Statement'
import {
  mockCase,
  mockProsecutor,
} from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

const mockReplace = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '',
      query: {
        id: 'test_id',
      },
      replace: mockReplace,
    }
  },
}))

const appealedCustodyCase = {
  ...mockCase(CaseType.CUSTODY),
  state: CaseState.ACCEPTED,
  decision: CaseDecision.ACCEPTING,
  prosecutorsOffice: mockProsecutor.institution,
  appealCase: {
    id: 'test_appeal_case_id',
    appealState: AppealCaseState.RECEIVED,
    appealRulingDecision: AppealCaseRulingDecision.CHANGED,
  },
}

const renderStatementAs = (user: User) =>
  render(
    <IntlProviderWrapper>
      <ApolloProvider client={new ApolloClient({ cache: new InMemoryCache() })}>
        <UserContext.Provider value={{ user }}>
          <FormContextWrapper theCase={appealedCustodyCase}>
            <Statement />
          </FormContextWrapper>
        </UserContext.Provider>
      </ApolloProvider>
    </IntlProviderWrapper>,
  )

describe('Statement', () => {
  afterEach(() => jest.clearAllMocks())

  it('should render checkbox for prosecutors to request the court of appeal ruling be not published', async () => {
    renderStatementAs(mockProsecutor)

    expect(await screen.findByRole('checkbox')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Greinargerð' }),
    ).toBeInTheDocument()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  // A prosecutor at another office - the reviewer at the public prosecutor's
  // office - is no party to the appeal. The backend refuses their statement,
  // but only after the file is uploaded, so the page must not let them start.
  describe('prosecutor at another office than the one that prosecutes the case', () => {
    const publicProsecutor = {
      ...mockProsecutor,
      institution: {
        id: 'public-prosecutors-office',
        type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        name: 'Ríkissaksóknari',
      },
    } as User

    it('should be sent back to the case', async () => {
      renderStatementAs(publicProsecutor)

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(
          expect.stringContaining(appealedCustodyCase.id),
        )
      })
    })

    it('should not be offered the upload', () => {
      renderStatementAs(publicProsecutor)

      expect(
        screen.queryByRole('heading', { name: 'Greinargerð' }),
      ).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })
  })

  it('should not render a checkbox for defenders to request the court of appeal ruling be not published', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProvider
          client={new ApolloClient({ cache: new InMemoryCache() })}
        >
          <UserContextWrapper userRole={UserRole.DEFENDER}>
            <FormContextWrapper
              theCase={{
                ...mockCase(CaseType.CUSTODY),
                state: CaseState.ACCEPTED,
                decision: CaseDecision.ACCEPTING,
                appealCase: {
                  id: 'test_appeal_case_id',
                  appealState: AppealCaseState.RECEIVED,
                  appealRulingDecision: AppealCaseRulingDecision.CHANGED,
                },
              }}
            >
              <Statement />
            </FormContextWrapper>
          </UserContextWrapper>
        </ApolloProvider>
      </IntlProviderWrapper>,
    )

    await waitFor(() => {
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })
  })
})
