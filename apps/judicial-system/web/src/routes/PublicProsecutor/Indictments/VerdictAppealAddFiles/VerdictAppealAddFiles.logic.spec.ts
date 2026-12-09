import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  AppealCaseState,
  AppealCaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { getVerdictAppealAddFilesCaseNumber } from './VerdictAppealAddFiles.logic'

describe('getVerdictAppealAddFilesCaseNumber', () => {
  const verdictAppealCase = (
    appealCaseNumber?: string,
  ): WorkingCase['verdictAppealCase'] => ({
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    appealCaseNumber,
  })

  it('uses the court of appeals number when the appeal has one', () => {
    expect(
      getVerdictAppealAddFilesCaseNumber({
        courtCaseNumber: 'S-123/2026',
        verdictAppealCase: verdictAppealCase('555/2026'),
      }),
    ).toBe('555/2026')
  })

  it('falls back to the district court number', () => {
    expect(
      getVerdictAppealAddFilesCaseNumber({
        courtCaseNumber: 'S-123/2026',
        verdictAppealCase: verdictAppealCase(),
      }),
    ).toBe('S-123/2026')
  })

  it('has nothing when neither number exists', () => {
    expect(
      getVerdictAppealAddFilesCaseNumber({ verdictAppealCase: null }),
    ).toBeUndefined()
  })
})
