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

  const workingCase = () =>
    ({
      indictmentReviewer: { id: 'reviewer_id' },
      appealProsecutor: { id: appealProsecutor.id },
      defendants: [],
      verdictAppealCase: {
        id: 'appeal_case_id',
        appealState: AppealCaseState.RECEIVED,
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
