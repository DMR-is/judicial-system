import { GraphQLError } from 'graphql'
import { ApolloError } from '@apollo/client'
import { renderHook } from '@testing-library/react'

import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import useIndictmentCounts from './index'

const mockCreateMutation = jest.fn()
const mockDeleteMutation = jest.fn()
const mockUpdateMutation = jest.fn()
const mockReorderMutation = jest.fn()

jest.mock('./createIndictmentCount.generated', () => ({
  useCreateIndictmentCountMutation: () => [mockCreateMutation],
}))

jest.mock('./deleteIndictmentCount.generated', () => ({
  useDeleteIndictmentCountMutation: () => [mockDeleteMutation],
}))

jest.mock('./updateIndictmentCount.generated', () => ({
  useUpdateIndictmentCountMutation: () => [mockUpdateMutation],
}))

jest.mock('./reorderIndictmentCounts.generated', () => ({
  useReorderIndictmentCountsMutation: () => [mockReorderMutation],
}))

// The real toast logs a line of its own; mocking it leaves console.error
// with only the hook's line.
jest.mock('@judicial/judicial-system-web/src/utils/toast', () => ({
  toast: { error: jest.fn() },
}))

type Hook = ReturnType<typeof useIndictmentCounts>

const incidentDescription = 'Ákærði ók bifreiðinni AB123 undir áhrifum'

const create = (hook: Hook) => hook.createIndictmentCount('case-id')
const remove = (hook: Hook) => hook.deleteIndictmentCount('case-id', 'count-id')
const update = (hook: Hook) =>
  hook.updateIndictmentCount('case-id', 'count-id', { incidentDescription })
const reorder = (hook: Hook) =>
  hook.reorderIndictmentCounts('case-id', [{ id: 'count-id', displayOrder: 1 }])

const failedToFetch = new TypeError('Failed to fetch')

// What graphql-js answers when it rejects a variable: the message quotes the
// input it was given.
const rejectedInput = new ApolloError({
  graphQLErrors: [
    new GraphQLError(
      `Variable "$input" got invalid value { incidentDescription: "${incidentDescription}" }`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    ),
  ],
})

const serverDown = new ApolloError({
  networkError: new Error('Response not successful: Received status code 502'),
})

describe('useIndictmentCounts failure logging', () => {
  let consoleError: jest.SpyInstance

  beforeEach(() => {
    jest.mocked(toast.error).mockReset()
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {
      // Keep the expected error lines out of the test output
    })
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  it.each([
    {
      name: 'create throws',
      mutation: mockCreateMutation,
      settle: () => Promise.reject(failedToFetch),
      call: create,
      log: 'Indictment count create threw for case case-id: TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að stofna nýjan ákærulið'],
    },
    {
      name: 'create resolves without data',
      mutation: mockCreateMutation,
      settle: () => Promise.resolve({}),
      call: create,
      log: 'Indictment count create returned no data for case case-id',
      toastMessages: ['Upp kom villa við að stofna nýjan ákærulið'],
    },
    {
      name: 'delete throws',
      mutation: mockDeleteMutation,
      settle: () => Promise.reject(failedToFetch),
      call: remove,
      log: 'Indictment count delete threw for count count-id of case case-id: TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að eyða ákærulið'],
    },
    {
      // The page shows nothing here, so the log is the only trace.
      name: 'delete resolves without deleting',
      mutation: mockDeleteMutation,
      settle: () => Promise.resolve({}),
      call: remove,
      log: 'Indictment count delete returned no data for count count-id of case case-id',
      toastMessages: [],
    },
    {
      name: 'update throws',
      mutation: mockUpdateMutation,
      settle: () => Promise.reject(failedToFetch),
      call: update,
      log: 'Indictment count update threw for count count-id of case case-id: TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'update resolves without data',
      mutation: mockUpdateMutation,
      settle: () => Promise.resolve({}),
      call: update,
      log: 'Indictment count update returned no data for count count-id of case case-id',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'update is rejected with a GraphQL error quoting the input',
      mutation: mockUpdateMutation,
      settle: () => Promise.reject(rejectedInput),
      call: update,
      log: 'Indictment count update threw for count count-id of case case-id: ApolloError (GraphQL error codes: BAD_USER_INPUT; network error: none)',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'update fails with a network error',
      mutation: mockUpdateMutation,
      settle: () => Promise.reject(serverDown),
      call: update,
      log: 'Indictment count update threw for count count-id of case case-id: ApolloError (GraphQL error codes: none; network error: Error: Response not successful: Received status code 502)',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'reorder throws',
      mutation: mockReorderMutation,
      settle: () => Promise.reject(failedToFetch),
      call: reorder,
      log: 'Indictment count reorder threw for case case-id: TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að endurraða ákæruliðum'],
    },
    {
      name: 'reorder resolves without data',
      mutation: mockReorderMutation,
      settle: () => Promise.resolve({}),
      call: reorder,
      log: 'Indictment count reorder returned no data for case case-id',
      toastMessages: ['Upp kom villa við að endurraða ákæruliðum'],
    },
  ])(
    'logs one line and leaves the toast as it was when $name',
    async ({ mutation, settle, call, log, toastMessages }) => {
      mutation.mockImplementationOnce(settle)
      const { result } = renderHook(() => useIndictmentCounts())

      await call(result.current)

      expect(consoleError.mock.calls).toEqual([[log]])
      expect(jest.mocked(toast.error).mock.calls).toEqual(
        toastMessages.map((message) => [message]),
      )
    },
  )
})
