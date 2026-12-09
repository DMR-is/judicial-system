import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockUser } from '@judicial/judicial-system-web/src/utils/mocks'

import { canAccessVerdictAppealStatementPage } from './Statement.logic'

describe('canAccessVerdictAppealStatementPage', () => {
  const prosecutor = mockUser(UserRole.PROSECUTOR)
  const appealProsecutor: User = {
    ...prosecutor,
    id: 'appeal_prosecutor_id',
    institution: prosecutor.institution && {
      ...prosecutor.institution,
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  }

  const workingCase = (appealState = AppealCaseState.RECEIVED) =>
    ({
      indictmentReviewer: { id: 'reviewer_id' },
      appealProsecutor: { id: appealProsecutor.id },
      defendants: [],
      verdictAppealCase: {
        id: 'appeal_case_id',
        appealState,
        statementDeadlines: [
          {
            id: 'prosecution_deadline',
            deadline: '2026-09-14T00:00:00.000Z',
            isExpired: false,
          },
        ],
        appealEventLogs: [],
      },
    } as unknown as WorkingCase)

  it('lets the appeal prosecutor in without a party', () => {
    expect(
      canAccessVerdictAppealStatementPage(workingCase(), appealProsecutor, {}),
    ).toBe(true)
  })

  it('keeps the appealProsecutor out once the appeal is completed', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(AppealCaseState.COMPLETED),
        appealProsecutor,
        {},
      ),
    ).toBe(false)
  })

  it('keeps a public prosecution prosecutor who is not on the case out', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(),
        { ...appealProsecutor, id: 'other_id' },
        {},
      ),
    ).toBe(false)
  })

  it('keeps the case reviewer out', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(),
        { ...appealProsecutor, id: 'reviewer_id' },
        {},
      ),
    ).toBe(false)
  })

  it('keeps a district prosecutor out', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(),
        { ...prosecutor, id: appealProsecutor.id },
        {},
      ),
    ).toBe(false)
  })
})
