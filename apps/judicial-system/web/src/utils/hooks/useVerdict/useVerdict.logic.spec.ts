import type { Verdict } from '@judicial/judicial-system-web/src/graphql/schema'
import { VerdictServiceStatus } from '@judicial/judicial-system-web/src/graphql/schema'

import { getVerdictQueryInput } from './useVerdict.logic'

describe('getVerdictQueryInput', () => {
  it.each<
    [string, Verdict | undefined, ReturnType<typeof getVerdictQueryInput>]
  >([
    [
      'a verdict with the police and both ids',
      {
        id: 'verdict_id',
        caseId: 'case_id',
        defendantId: 'defendant_id',
        externalPoliceDocumentId: 'police_doc',
      },
      { caseId: 'case_id', defendantId: 'defendant_id' },
    ],
    [
      'a verdict with the police without a case id',
      {
        id: 'verdict_id',
        defendantId: 'defendant_id',
        externalPoliceDocumentId: 'police_doc',
      } as Verdict,
      undefined,
    ],
    [
      'a verdict with the police without a defendant id',
      {
        id: 'verdict_id',
        caseId: 'case_id',
        externalPoliceDocumentId: 'police_doc',
      } as Verdict,
      undefined,
    ],
    [
      'a verdict with a recorded service status',
      {
        id: 'verdict_id',
        caseId: 'case_id',
        defendantId: 'defendant_id',
        externalPoliceDocumentId: 'police_doc',
        serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
      },
      undefined,
    ],
    [
      'a verdict not with the police',
      { id: 'verdict_id', caseId: 'case_id', defendantId: 'defendant_id' },
      undefined,
    ],
  ])('returns the expected input for %s', (_, verdict, expected) => {
    expect(getVerdictQueryInput(verdict)).toEqual(expected)
  })
})
