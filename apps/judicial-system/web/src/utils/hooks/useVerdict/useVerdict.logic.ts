import type {
  Verdict,
  VerdictQueryInput,
} from '@judicial/judicial-system-web/src/graphql/schema'

// A verdict handed to the police has its service status fetched from them
// until a status has been recorded.
export const isVerdictServiceStatusFetchedFromPolice = (
  verdict?: Verdict,
): boolean =>
  Boolean(verdict?.externalPoliceDocumentId) && !verdict?.serviceStatus

// The input for fetching the verdict's service status from the police, or
// undefined when there is nothing to fetch. Not every case query selects the
// verdict's case and defendant ids, and a query with an empty id asks for a
// route that does not exist, so a verdict without both ids gets no query.
export const getVerdictQueryInput = (
  verdict?: Verdict,
): VerdictQueryInput | undefined => {
  if (!verdict || !isVerdictServiceStatusFetchedFromPolice(verdict)) {
    return undefined
  }

  const { caseId, defendantId } = verdict

  if (!caseId || !defendantId) {
    return undefined
  }

  return { caseId, defendantId }
}
