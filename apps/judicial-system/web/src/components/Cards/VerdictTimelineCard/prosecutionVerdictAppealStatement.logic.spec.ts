import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockUser } from '@judicial/judicial-system-web/src/utils/mocks'

import {
  canProsecutorFileVerdictStatement,
  getProsecutionStatementStatusItem,
} from './prosecutionVerdictAppealStatement.logic'

const publicProsecutor = (id: string): User => {
  const user = mockUser(UserRole.PROSECUTOR)

  return {
    ...user,
    id,
    institution: user.institution && {
      ...user.institution,
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  }
}

const prosecutionDeadline = {
  id: 'prosecution_deadline',
  deadline: '2026-09-14T00:00:00.000Z',
  isExpired: false,
}

const defendantDeadline = {
  id: 'defendant_deadline',
  defendantId: 'defendant_id',
  deadline: '2026-09-20T00:00:00.000Z',
  isExpired: false,
}

const prosecutionStatementSent = {
  id: 'statement_sent',
  eventType: AppealEventType.APPEAL_STATEMENT_SENT,
  userRole: UserRole.PROSECUTOR,
  created: '2026-09-12T10:00:00.000Z',
}

const defenderStatementSent = {
  id: 'defender_statement_sent',
  eventType: AppealEventType.APPEAL_STATEMENT_SENT,
  userRole: UserRole.DEFENDER,
  defendantId: 'defendant_id',
  created: '2026-09-13T10:00:00.000Z',
}

describe('getProsecutionStatementStatusItem', () => {
  const openAppeal = {
    appealState: AppealCaseState.RECEIVED,
    statementDeadlines: [prosecutionDeadline, defendantDeadline],
    appealEventLogs: [],
  }

  it('shows the prosecution deadline while nothing has been filed', () => {
    expect(getProsecutionStatementStatusItem(openAppeal)).toEqual({
      text: 'Frestur til að skila greinargerð er til 14.09.2026',
    })
  })

  it('says the deadline has run out when it has expired', () => {
    expect(
      getProsecutionStatementStatusItem({
        ...openAppeal,
        statementDeadlines: [{ ...prosecutionDeadline, isExpired: true }],
      }),
    ).toEqual({ text: 'Frestur til að skila greinargerð rann út 14.09.2026' })
  })

  it('shows when the statement was sent once the prosecution has filed', () => {
    expect(
      getProsecutionStatementStatusItem({
        ...openAppeal,
        appealEventLogs: [prosecutionStatementSent],
      }),
    ).toEqual({ text: 'Greinargerð send 12.09.2026' })
  })

  it('does not count a defender filing as the prosecution statement', () => {
    expect(
      getProsecutionStatementStatusItem({
        ...openAppeal,
        appealEventLogs: [defenderStatementSent],
      }),
    ).toEqual({ text: 'Frestur til að skila greinargerð er til 14.09.2026' })
  })

  it('is absent without a prosecution deadline or filing', () => {
    expect(
      getProsecutionStatementStatusItem({
        ...openAppeal,
        statementDeadlines: [defendantDeadline],
      }),
    ).toBeUndefined()
  })

  it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
    'is absent once the appeal is %s',
    (appealState) => {
      expect(
        getProsecutionStatementStatusItem({
          ...openAppeal,
          appealState,
          appealEventLogs: [prosecutionStatementSent],
        }),
      ).toBeUndefined()
    },
  )
})

describe('canProsecutorFileVerdictStatement', () => {
  const reviewer = publicProsecutor('reviewer_id')
  const appealProsecutor = publicProsecutor('appeal_prosecutor_id')

  const workingCase = (
    verdictAppealCase: Partial<
      NonNullable<WorkingCase['verdictAppealCase']>
    > = {},
  ) =>
    ({
      indictmentReviewer: { id: reviewer.id },
      appealProsecutor: { id: appealProsecutor.id },
      verdictAppealCase: {
        id: 'appeal_case_id',
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [prosecutionDeadline],
        appealEventLogs: [],
        ...verdictAppealCase,
      },
    } as unknown as WorkingCase)

  it('allows the appeal prosecutor', () => {
    expect(
      canProsecutorFileVerdictStatement(workingCase(), appealProsecutor),
    ).toBe(true)
  })

  it('refuses the case reviewer', () => {
    expect(canProsecutorFileVerdictStatement(workingCase(), reviewer)).toBe(
      false,
    )
  })

  it('allows filing after the deadline has expired', () => {
    expect(
      canProsecutorFileVerdictStatement(
        workingCase({
          statementDeadlines: [{ ...prosecutionDeadline, isExpired: true }],
        }),
        appealProsecutor,
      ),
    ).toBe(true)
  })

  it('refuses another public prosecution prosecutor', () => {
    expect(
      canProsecutorFileVerdictStatement(
        workingCase(),
        publicProsecutor('other_id'),
      ),
    ).toBe(false)
  })

  it('refuses public prosecution office staff and district prosecutors', () => {
    expect(
      canProsecutorFileVerdictStatement(workingCase(), {
        ...mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        id: appealProsecutor.id,
      }),
    ).toBe(false)
    expect(
      canProsecutorFileVerdictStatement(workingCase(), {
        ...mockUser(UserRole.PROSECUTOR),
        id: appealProsecutor.id,
      }),
    ).toBe(false)
    expect(canProsecutorFileVerdictStatement(workingCase(), undefined)).toBe(
      false,
    )
  })

  it('refuses without a prosecution deadline', () => {
    expect(
      canProsecutorFileVerdictStatement(
        workingCase({ statementDeadlines: [defendantDeadline] }),
        appealProsecutor,
      ),
    ).toBe(false)
  })

  it('refuses once the prosecution has filed', () => {
    expect(
      canProsecutorFileVerdictStatement(
        workingCase({ appealEventLogs: [prosecutionStatementSent] }),
        appealProsecutor,
      ),
    ).toBe(false)
  })

  it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
    'refuses once the appeal is %s',
    (appealState) => {
      expect(
        canProsecutorFileVerdictStatement(
          workingCase({ appealState }),
          appealProsecutor,
        ),
      ).toBe(false)
    },
  )
})
