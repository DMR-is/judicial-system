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
  const reviewer: User = {
    ...prosecutor,
    id: 'reviewer_id',
    institution: prosecutor.institution && {
      ...prosecutor.institution,
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  }

  const workingCase = (appealState = AppealCaseState.RECEIVED) =>
    ({
      indictmentReviewer: { id: reviewer.id },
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

  it('lets the reviewing public prosecution prosecutor in without a party', () => {
    expect(
      canAccessVerdictAppealStatementPage(workingCase(), reviewer, {}),
    ).toBe(true)
  })

  it('keeps the reviewer out once the appeal is completed', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(AppealCaseState.COMPLETED),
        reviewer,
        {},
      ),
    ).toBe(false)
  })

  it('keeps a public prosecution prosecutor who is not on the case out', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(),
        { ...reviewer, id: 'other_id' },
        {},
      ),
    ).toBe(false)
  })

  it('keeps a district prosecutor out', () => {
    expect(
      canAccessVerdictAppealStatementPage(
        workingCase(),
        { ...prosecutor, id: reviewer.id },
        {},
      ),
    ).toBe(false)
  })
})
