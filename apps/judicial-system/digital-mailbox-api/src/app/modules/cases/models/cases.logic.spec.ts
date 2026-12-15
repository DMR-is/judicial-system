import { AppealCaseState, CaseState } from '@judicial/judicial-system/types'

import { InternalCasesResponse } from './internal/internalCases.response'
import { isCaseCompletedForDefendant } from './cases.logic'

const defendantId = 'defendant-id'

const sentService = (
  overrides: Partial<{
    defendantId: string
    externalPoliceDocumentId: string
  }> = {},
) => ({
  id: 'service-id',
  defendantId,
  externalPoliceDocumentId: 'police-document-id',
  sentToServiceDate: new Date(),
  ...overrides,
})

const listedCase = ({
  state = CaseState.COMPLETED,
  appealState,
  services = [],
}: {
  state?: CaseState
  appealState?: AppealCaseState
  services?: ReturnType<typeof sentService>[]
}): InternalCasesResponse => ({
  id: 'case-id',
  courtCaseNumber: 'S-1/2026',
  type: 'INDICTMENT',
  state,
  defendants: [{ id: defendantId }],
  verdictAppealCase: appealState
    ? { id: 'appeal-id', appealState, appealSummonses: [{ id: 's', services }] }
    : undefined,
})

describe('isCaseCompletedForDefendant', () => {
  it.each`
    description                                              | input                                                                                                                 | expected
    ${'a case still in the district court'}                  | ${listedCase({ state: CaseState.RECEIVED })}                                                                          | ${false}
    ${'a completed case with no appeal'}                     | ${listedCase({})}                                                                                                     | ${true}
    ${'an appeal whose summons has not been sent'}           | ${listedCase({ appealState: AppealCaseState.RECEIVED })}                                                              | ${true}
    ${'a summons the police do not hold yet'}                | ${listedCase({ appealState: AppealCaseState.RECEIVED, services: [sentService({ externalPoliceDocumentId: '' })] })}   | ${true}
    ${'a summons sent to a co-defendant only'}               | ${listedCase({ appealState: AppealCaseState.RECEIVED, services: [sentService({ defendantId: 'other-defendant' })] })} | ${true}
    ${'a summons sent to the defendant'}                     | ${listedCase({ appealState: AppealCaseState.RECEIVED, services: [sentService()] })}                                   | ${false}
    ${'a summons sent and the appeal ready to be completed'} | ${listedCase({ appealState: AppealCaseState.READY_TO_COMPLETE, services: [sentService()] })}                          | ${false}
    ${'a completed appeal'}                                  | ${listedCase({ appealState: AppealCaseState.COMPLETED, services: [sentService()] })}                                  | ${true}
    ${'a withdrawn appeal'}                                  | ${listedCase({ appealState: AppealCaseState.WITHDRAWN, services: [sentService()] })}                                  | ${true}
  `('$description is completed: $expected', ({ input, expected }) => {
    expect(isCaseCompletedForDefendant(input)).toBe(expected)
  })
})
