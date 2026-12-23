import type { ApolloClient } from '@apollo/client'
import { useApolloClient } from '@apollo/client'
import type { MockedResponse } from '@apollo/client/testing'
import { MockedProvider } from '@apollo/client/testing'
import { act, render, waitFor } from '@testing-library/react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  CaseOrigin,
  CaseState,
  CaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  FormContextWrapper,
  IntlProviderWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import { PoliceCaseInfo } from './PoliceCaseInfo'
import { PoliceCaseInfoDocument } from './policeCaseInfo.generated'

const theCase: WorkingCase = {
  id: 'case-1',
  created: '2026-01-01T00:00:00.000Z',
  type: CaseType.INDICTMENT,
  origin: CaseOrigin.LOKE,
  state: CaseState.DRAFT,
  policeCaseNumbers: [],
}

const firstCase = {
  __typename: 'PoliceCaseInfo',
  policeCaseNumber: '000-2026-000001',
  place: 'Staður 1',
  licencePlate: null,
  date: null,
  subtypes: null,
}

const secondCase = {
  __typename: 'PoliceCaseInfo',
  policeCaseNumber: '000-2026-000002',
  place: 'Staður 2',
  licencePlate: null,
  date: null,
  subtypes: null,
}

const renderPoliceCaseInfo = (
  mocks: MockedResponse[],
  onPoliceCaseInfoLoaded: jest.Mock,
) => (
  <MockedProvider mocks={mocks}>
    <IntlProviderWrapper>
      <FormContextWrapper theCase={theCase}>
        <PoliceCaseInfo
          onPoliceCaseInfoLoaded={onPoliceCaseInfoLoaded}
          onAddPoliceCaseInfo={jest.fn()}
        />
      </FormContextWrapper>
    </IntlProviderWrapper>
  </MockedProvider>
)

describe('PoliceCaseInfo', () => {
  it('does not pass the police cases on again when only the callback changes', async () => {
    const mocks = [
      {
        request: {
          query: PoliceCaseInfoDocument,
          variables: { input: { caseId: 'case-1' } },
        },
        result: { data: { policeCaseInfo: [firstCase] } },
      },
    ]
    const firstCallback = jest.fn()
    const secondCallback = jest.fn()

    const { rerender } = render(renderPoliceCaseInfo(mocks, firstCallback))

    await waitFor(() => expect(firstCallback).toHaveBeenCalledWith([firstCase]))

    rerender(renderPoliceCaseInfo(mocks, secondCallback))

    expect(firstCallback).toHaveBeenCalledTimes(1)
    expect(secondCallback).not.toHaveBeenCalled()
  })

  it('passes on the police cases of a refetch', async () => {
    const request = {
      query: PoliceCaseInfoDocument,
      variables: { input: { caseId: 'case-1' } },
    }
    const onPoliceCaseInfoLoaded = jest.fn()
    let client: ApolloClient<object> | undefined
    const CaptureClient = () => {
      client = useApolloClient()
      return null
    }

    render(
      <MockedProvider
        mocks={[
          { request, result: { data: { policeCaseInfo: [firstCase] } } },
          {
            request,
            result: { data: { policeCaseInfo: [firstCase, secondCase] } },
          },
        ]}
      >
        <IntlProviderWrapper>
          <FormContextWrapper theCase={theCase}>
            <CaptureClient />
            <PoliceCaseInfo
              onPoliceCaseInfoLoaded={onPoliceCaseInfoLoaded}
              onAddPoliceCaseInfo={jest.fn()}
            />
          </FormContextWrapper>
        </IntlProviderWrapper>
      </MockedProvider>,
    )

    await waitFor(() =>
      expect(onPoliceCaseInfoLoaded).toHaveBeenCalledWith([firstCase]),
    )

    await act(async () => {
      if (!client) {
        throw new Error('No Apollo client')
      }

      await client.refetchQueries({ include: [PoliceCaseInfoDocument] })
    })

    await waitFor(() =>
      expect(onPoliceCaseInfoLoaded).toHaveBeenLastCalledWith([
        firstCase,
        secondCase,
      ]),
    )
  })
})
