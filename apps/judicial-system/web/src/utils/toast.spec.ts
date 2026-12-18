import { GraphQLError } from 'graphql'
import { ApolloError } from '@apollo/client'

// eslint-disable-next-line no-restricted-imports
import { toast as uiToast } from '@judicial/island-ui/core'

import { toast } from './toast'

describe('toast', () => {
  let consoleError: jest.SpyInstance
  let uiToastError: jest.SpyInstance
  let uiToastSuccess: jest.SpyInstance

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation()
    uiToastError = jest.spyOn(uiToast, 'error').mockImplementation()
    uiToastSuccess = jest.spyOn(uiToast, 'success').mockImplementation()
  })

  afterEach(() => {
    consoleError.mockRestore()
    uiToastError.mockRestore()
    uiToastSuccess.mockRestore()
  })

  test('should log and show an error toast', () => {
    toast.error('Upp kom villa', { autoClose: 1000 })

    expect(consoleError).toHaveBeenCalledWith(
      'User-facing error: Upp kom villa',
    )
    expect(uiToastError).toHaveBeenCalledWith('Upp kom villa', {
      autoClose: 1000,
    })
  })

  test('should log the log message instead of the toast message when given', () => {
    toast.error('Ákærði: Jón Jónsson er ekki með kennitölu', {
      logMessage: 'Defendant has no national id',
    })

    expect(consoleError).toHaveBeenCalledWith(
      'User-facing error: Defendant has no national id',
    )
    expect(uiToastError).toHaveBeenCalledWith(
      'Ákærði: Jón Jónsson er ekki með kennitölu',
      {},
    )
  })

  const incidentDescription = 'Ákærði ók bifreiðinni AB123 undir áhrifum'

  test.each([
    {
      name: 'an ordinary error by name and message',
      options: {
        context: 'case case-id',
        error: new TypeError('Failed to fetch'),
      },
      log: 'User-facing error: Upp kom villa (case case-id): TypeError: Failed to fetch',
    },
    {
      // What graphql-js answers when it rejects a variable: the message
      // quotes the input it was given, which must stay out of the log.
      name: 'a GraphQL error by code, without its message',
      options: {
        context: 'case case-id',
        error: new ApolloError({
          graphQLErrors: [
            new GraphQLError(
              `Variable "$input" got invalid value { incidentDescription: "${incidentDescription}" }`,
              { extensions: { code: 'BAD_USER_INPUT' } },
            ),
          ],
        }),
      },
      log: 'User-facing error: Upp kom villa (case case-id): ApolloError (GraphQL error codes: BAD_USER_INPUT; network error: none)',
    },
    {
      name: 'a network error by its own message',
      options: {
        error: new ApolloError({
          networkError: new Error(
            'Response not successful: Received status code 502',
          ),
        }),
      },
      log: 'User-facing error: Upp kom villa: ApolloError (GraphQL error codes: none; network error: Error: Response not successful: Received status code 502)',
    },
    {
      // Their messages are not known to be free of case content.
      name: 'client and protocol errors by type and count',
      options: {
        error: new ApolloError({
          clientErrors: [new TypeError(incidentDescription)],
          protocolErrors: [{ message: incidentDescription, extensions: [] }],
        }),
      },
      log: 'User-facing error: Upp kom villa: ApolloError (GraphQL error codes: none; network error: none; client errors: TypeError; protocol errors: 1)',
    },
    {
      name: 'a thrown value that is not an error by type only',
      options: { error: incidentDescription },
      log: 'User-facing error: Upp kom villa: non-Error value of type string',
    },
    {
      name: 'a reason when nothing was thrown',
      options: { context: 'case case-id', reason: 'no data' },
      log: 'User-facing error: Upp kom villa (case case-id): no data',
    },
  ])('should log $name and keep it out of the toast', ({ options, log }) => {
    toast.error('Upp kom villa', options)

    expect(consoleError.mock.calls).toEqual([[log]])
    expect(uiToastError.mock.calls).toEqual([['Upp kom villa', {}]])
  })

  test('should not log non-error toasts', () => {
    toast.success('Dómur skráður')

    expect(consoleError).not.toHaveBeenCalled()
    expect(uiToastSuccess).toHaveBeenCalledWith('Dómur skráður', undefined)
  })
})
