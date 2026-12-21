import { renderHook } from '@testing-library/react'

// eslint-disable-next-line no-restricted-imports
import { toast as uiToast } from '@judicial/island-ui/core'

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

type Hook = ReturnType<typeof useIndictmentCounts>

const incidentDescription = 'Ákærði ók bifreiðinni AB123 undir áhrifum'

const create = (hook: Hook) => hook.createIndictmentCount('case-id')
const remove = (hook: Hook) => hook.deleteIndictmentCount('case-id', 'count-id')
const update = (hook: Hook) =>
  hook.updateIndictmentCount('case-id', 'count-id', { incidentDescription })
const reorder = (hook: Hook) =>
  hook.reorderIndictmentCounts('case-id', [{ id: 'count-id', displayOrder: 1 }])

const failedToFetch = new TypeError('Failed to fetch')

describe('useIndictmentCounts failure logging', () => {
  let consoleError: jest.SpyInstance
  let uiToastError: jest.SpyInstance

  beforeEach(() => {
    uiToastError = jest.spyOn(uiToast, 'error').mockImplementation()
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {
      // Keep the expected error lines out of the test output
    })
  })

  afterEach(() => {
    consoleError.mockRestore()
    uiToastError.mockRestore()
  })

  it.each([
    {
      name: 'create throws',
      mutation: mockCreateMutation,
      settle: () => Promise.reject(failedToFetch),
      call: create,
      log: 'User-facing error: Upp kom villa við að stofna nýjan ákærulið (case case-id): TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að stofna nýjan ákærulið'],
    },
    {
      name: 'create resolves without data',
      mutation: mockCreateMutation,
      settle: () => Promise.resolve({}),
      call: create,
      log: 'User-facing error: Upp kom villa við að stofna nýjan ákærulið (case case-id): no data',
      toastMessages: ['Upp kom villa við að stofna nýjan ákærulið'],
    },
    {
      name: 'delete throws',
      mutation: mockDeleteMutation,
      settle: () => Promise.reject(failedToFetch),
      call: remove,
      log: 'User-facing error: Upp kom villa við að eyða ákærulið (count count-id of case case-id): TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að eyða ákærulið'],
    },
    {
      // The page shows nothing here, so the log is the only trace.
      name: 'delete resolves without deleting',
      mutation: mockDeleteMutation,
      settle: () => Promise.resolve({}),
      call: remove,
      log: 'Indictment count was not deleted (count count-id of case case-id): no data',
      toastMessages: [],
    },
    {
      name: 'delete is answered with deleted: false',
      mutation: mockDeleteMutation,
      settle: () =>
        Promise.resolve({
          data: { deleteIndictmentCount: { deleted: false } },
        }),
      call: remove,
      log: 'Indictment count was not deleted (count count-id of case case-id): deleted: false',
      toastMessages: [],
    },
    {
      name: 'update throws',
      mutation: mockUpdateMutation,
      settle: () => Promise.reject(failedToFetch),
      call: update,
      log: 'User-facing error: Upp kom villa við að uppfæra ákærulið (count count-id of case case-id): TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'update resolves without data',
      mutation: mockUpdateMutation,
      settle: () => Promise.resolve({}),
      call: update,
      log: 'User-facing error: Upp kom villa við að uppfæra ákærulið (count count-id of case case-id): no data',
      toastMessages: ['Upp kom villa við að uppfæra ákærulið'],
    },
    {
      name: 'reorder throws',
      mutation: mockReorderMutation,
      settle: () => Promise.reject(failedToFetch),
      call: reorder,
      log: 'User-facing error: Upp kom villa við að endurraða ákæruliðum (case case-id): TypeError: Failed to fetch',
      toastMessages: ['Upp kom villa við að endurraða ákæruliðum'],
    },
    {
      name: 'reorder resolves without data',
      mutation: mockReorderMutation,
      settle: () => Promise.resolve({}),
      call: reorder,
      log: 'User-facing error: Upp kom villa við að endurraða ákæruliðum (case case-id): no data',
      toastMessages: ['Upp kom villa við að endurraða ákæruliðum'],
    },
  ])(
    'logs one line and leaves the toast as it was when $name',
    async ({ mutation, settle, call, log, toastMessages }) => {
      mutation.mockImplementationOnce(settle)
      const { result } = renderHook(() => useIndictmentCounts())

      await call(result.current)

      expect(consoleError.mock.calls).toEqual([[log]])
      expect(uiToastError.mock.calls).toEqual(
        toastMessages.map((message) => [message, {}]),
      )
    },
  )
})
