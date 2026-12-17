import { ApolloError } from '@apollo/client'

// Describes a caught value for the log without any case content. An
// ApolloError's own message repeats the server's GraphQL error messages, and
// one that rejects a variable quotes the input it was given, so only the
// error codes are named. A network error's message is the browser's or the
// status code. A thrown value that is not an Error could be anything, so
// only its type is named.
export const describeError = (error: unknown) => {
  if (error instanceof ApolloError) {
    const codes = error.graphQLErrors.map(
      (graphQLError) => graphQLError.extensions?.code ?? 'no code',
    )
    const network = error.networkError
      ? `${error.networkError.name}: ${error.networkError.message}`
      : 'none'

    return `ApolloError (GraphQL error codes: ${
      codes.join(', ') || 'none'
    }; network error: ${network})`
  }

  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : `non-Error value of type ${typeof error}`
}
