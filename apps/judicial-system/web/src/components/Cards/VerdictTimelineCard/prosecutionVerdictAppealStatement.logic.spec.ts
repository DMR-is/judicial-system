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

  it.each([
    {
      name: 'shows the prosecution deadline while nothing has been filed',
      appeal: openAppeal,
      expected: { text: 'Frestur til að skila greinargerð er til 14.09.2026' },
    },
    {
      name: 'says the deadline has run out when it has expired',
      appeal: {
        ...openAppeal,
        statementDeadlines: [{ ...prosecutionDeadline, isExpired: true }],
      },
      expected: { text: 'Frestur til að skila greinargerð rann út 14.09.2026' },
    },
    {
      name: 'shows when the statement was sent once the prosecution has filed',
      appeal: { ...openAppeal, appealEventLogs: [prosecutionStatementSent] },
      expected: { text: 'Greinargerð send 12.09.2026' },
    },
    {
      name: 'does not count a defender filing as the prosecution statement',
      appeal: { ...openAppeal, appealEventLogs: [defenderStatementSent] },
      expected: { text: 'Frestur til að skila greinargerð er til 14.09.2026' },
    },
    {
      name: 'is absent without a prosecution deadline or filing',
      appeal: { ...openAppeal, statementDeadlines: [defendantDeadline] },
      expected: undefined,
    },
    ...[AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN].map(
      (appealState) => ({
        name: `is absent once the appeal is ${appealState}`,
        appeal: {
          ...openAppeal,
          appealState,
          appealEventLogs: [prosecutionStatementSent],
        },
        expected: undefined,
      }),
    ),
  ])('$name', ({ appeal, expected }) => {
    expect(getProsecutionStatementStatusItem(appeal)).toEqual(expected)
  })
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

  it.each<{
    name: string
    appeal?: Partial<NonNullable<WorkingCase['verdictAppealCase']>>
    user: User | undefined
    expected: boolean
  }>([
    {
      name: 'allows the appeal prosecutor',
      user: appealProsecutor,
      expected: true,
    },
    {
      name: 'allows filing after the deadline has expired',
      appeal: {
        statementDeadlines: [{ ...prosecutionDeadline, isExpired: true }],
      },
      user: appealProsecutor,
      expected: true,
    },
    { name: 'refuses the case reviewer', user: reviewer, expected: false },
    {
      name: 'refuses another public prosecution prosecutor',
      user: publicProsecutor('other_id'),
      expected: false,
    },
    {
      name: 'refuses public prosecution office staff',
      user: {
        ...mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        id: appealProsecutor.id,
      },
      expected: false,
    },
    {
      name: 'refuses a district prosecutor',
      user: { ...mockUser(UserRole.PROSECUTOR), id: appealProsecutor.id },
      expected: false,
    },
    { name: 'refuses without a user', user: undefined, expected: false },
    {
      name: 'refuses without a prosecution deadline',
      appeal: { statementDeadlines: [defendantDeadline] },
      user: appealProsecutor,
      expected: false,
    },
    {
      name: 'refuses once the prosecution has filed',
      appeal: { appealEventLogs: [prosecutionStatementSent] },
      user: appealProsecutor,
      expected: false,
    },
    ...[AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN].map(
      (appealState) => ({
        name: `refuses once the appeal is ${appealState}`,
        appeal: { appealState },
        user: appealProsecutor,
        expected: false,
      }),
    ),
  ])('$name', ({ appeal, user, expected }) => {
    expect(canProsecutorFileVerdictStatement(workingCase(appeal), user)).toBe(
      expected,
    )
  })
})
