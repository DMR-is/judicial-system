import type { WorkingCase } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import {
  type AppealCase,
  AppealCaseState,
  AppealCaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { withSavedAppealCaseNumber } from './CaseNumberInput.logic'

const caseWithVerdictAppeal = {
  id: 'case-id',
  verdictAppealCase: {
    id: 'verdict-appeal',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.APPEALED,
    appealCaseNumber: '12/2026',
  },
} as unknown as WorkingCase

describe('withSavedAppealCaseNumber', () => {
  it('takes the state and the received date from the saved appeal', () => {
    const result = withSavedAppealCaseNumber(
      caseWithVerdictAppeal,
      'verdict-appeal',
      {
        appealState: AppealCaseState.RECEIVED,
        appealReceivedByCourtDate: '2026-12-10T10:00:00.000Z',
      },
    )

    expect(result.verdictAppealCase).toEqual({
      ...caseWithVerdictAppeal.verdictAppealCase,
      appealState: AppealCaseState.RECEIVED,
      appealReceivedByCourtDate: '2026-12-10T10:00:00.000Z',
    })
  })

  // The user may have typed on while the request was out.
  it('keeps the number the user has', () => {
    const result = withSavedAppealCaseNumber(
      caseWithVerdictAppeal,
      'verdict-appeal',
      {
        id: 'verdict-appeal',
        appealCaseNumber: '1/2026',
        appealState: AppealCaseState.RECEIVED,
      } as AppealCase,
    )

    expect(result.verdictAppealCase?.appealCaseNumber).toBe('12/2026')
  })

  it('leaves the working case as it is when nothing was saved', () => {
    expect(
      withSavedAppealCaseNumber(
        caseWithVerdictAppeal,
        'verdict-appeal',
        undefined,
      ),
    ).toBe(caseWithVerdictAppeal)
  })
})
