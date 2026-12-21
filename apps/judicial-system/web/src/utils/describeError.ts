import { ApolloError } from '@apollo/client'

// Describes a caught value for the log without any case content. An
// ApolloError's own message repeats the server's GraphQL error messages, and
// one that rejects a variable quotes the input it was given, so only the
// error codes are named. A network error's message is the browser's or the
// status code. Errors raised inside the client are named by type and
// protocol errors are counted, for the same reason. A thrown value that is
// not an Error could be anything, so only its type is named.
export const describeError = (error: unknown) => {
  if (error instanceof ApolloError) {
    const codes = error.graphQLErrors.map(
      (graphQLError) => graphQLError.extensions?.code ?? 'no code',
    )
    const network = error.networkError
      ? `${error.networkError.name}: ${error.networkError.message}`
      : 'none'

    const client = error.clientErrors.length
      ? `; client errors: ${error.clientErrors
          .map((clientError) => clientError.name)
          .join(', ')}`
      : ''
    const protocol = error.protocolErrors.length
      ? `; protocol errors: ${error.protocolErrors.length}`
      : ''

    return `ApolloError (GraphQL error codes: ${
      codes.join(', ') || 'none'
    }; network error: ${network}${client}${protocol})`
  }

  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : `non-Error value of type ${typeof error}`
}
