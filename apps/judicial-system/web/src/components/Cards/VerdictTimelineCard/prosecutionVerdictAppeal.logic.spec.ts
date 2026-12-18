import type { AppealEventLog } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  defendantHasStandingVerdictAppeal,
  getProsecutionVerdictAppealDate,
  getProsecutionVerdictAppealItem,
  isReviewDecisionLocked,
} from './prosecutionVerdictAppeal.logic'

describe('getProsecutionVerdictAppealDate', () => {
  const event = (
    eventLog: Partial<AppealEventLog> & { created: string },
  ): AppealEventLog => ({
    id: `event_${eventLog.created}`,
    eventType: AppealEventType.APPEALED,
    defendantId: 'defendant_id',
    userRole: UserRole.PROSECUTOR,
    ...eventLog,
  })

  const appealDate = (
    appealEventLogs: AppealEventLog[],
    defendantId = 'defendant_id',
  ) => getProsecutionVerdictAppealDate({ appealEventLogs }, defendantId)

  it('should have no date without an appeal case', () => {
    expect(getProsecutionVerdictAppealDate(undefined, 'defendant_id')).toBe(
      undefined,
    )
    expect(getProsecutionVerdictAppealDate(null, 'defendant_id')).toBe(
      undefined,
    )
    expect(appealDate([])).toBe(undefined)
  })

  it('should report when the prosecution appealed', () => {
    expect(appealDate([event({ created: '2026-06-10T09:00:00.000Z' })])).toBe(
      '2026-06-10T09:00:00.000Z',
    )
  })

  // A verdict appeal is per defendant on both sides, so one defendant's appeal
  // says nothing about another's.
  it('should not read another defendant as appealed', () => {
    expect(
      appealDate(
        [event({ created: '2026-06-10T09:00:00.000Z' })],
        'other_defendant_id',
      ),
    ).toBe(undefined)
  })

  // The defence side of the same appeal case - a defender's own appeal, or one
  // the public prosecution office registered on their letter - is not the
  // prosecution's.
  it.each([UserRole.DEFENDER, UserRole.PUBLIC_PROSECUTOR_STAFF])(
    'should not read a %s appeal as the prosecution appealing',
    (userRole) => {
      expect(
        appealDate([event({ created: '2026-06-10T09:00:00.000Z', userRole })]),
      ).toBe(undefined)
    },
  )

  it('should read a prosecutor representative as the prosecution', () => {
    expect(
      appealDate([
        event({
          created: '2026-06-10T09:00:00.000Z',
          userRole: UserRole.PROSECUTOR_REPRESENTATIVE,
        }),
      ]),
    ).toBe('2026-06-10T09:00:00.000Z')
  })

  it('should have no date once the appeal is withdrawn', () => {
    expect(
      appealDate([
        event({ created: '2026-06-10T09:00:00.000Z' }),
        event({
          created: '2026-06-11T09:00:00.000Z',
          eventType: AppealEventType.APPEAL_WITHDRAWN,
        }),
      ]),
    ).toBe(undefined)
  })

  // The latest event decides, so a reviewer who changes their mind back while
  // the deadline still runs is an appellant again.
  it('should report a fresh appeal made after a withdrawal', () => {
    expect(
      appealDate([
        event({ created: '2026-06-10T09:00:00.000Z' }),
        event({
          created: '2026-06-11T09:00:00.000Z',
          eventType: AppealEventType.APPEAL_WITHDRAWN,
        }),
        event({ created: '2026-06-12T09:00:00.000Z' }),
      ]),
    ).toBe('2026-06-12T09:00:00.000Z')
  })

  // The defence side withdrawing says nothing about the prosecution's appeal,
  // even though both are events of the same appeal case.
  it('should ignore a withdrawal by the other side', () => {
    expect(
      appealDate([
        event({ created: '2026-06-10T09:00:00.000Z' }),
        event({
          created: '2026-06-11T09:00:00.000Z',
          eventType: AppealEventType.APPEAL_WITHDRAWN,
          userRole: UserRole.DEFENDER,
        }),
      ]),
    ).toBe('2026-06-10T09:00:00.000Z')
  })
})

describe('getProsecutionVerdictAppealItem', () => {
  it('should have no bullet until the prosecution appeals', () => {
    expect(
      getProsecutionVerdictAppealItem({ appealEventLogs: [] }, 'defendant_id'),
    ).toBe(undefined)
  })

  it('should word the bullet the same way on every card', () => {
    expect(
      getProsecutionVerdictAppealItem(
        {
          appealEventLogs: [
            {
              id: 'event_id',
              created: '2026-06-10T09:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.PROSECUTOR,
            },
          ],
        },
        'defendant_id',
      ),
    ).toEqual({ text: 'Ákæruvaldið áfrýjaði 10.06.2026' })
  })
})

describe('defendantHasStandingVerdictAppeal', () => {
  it('is true while either side still stands', () => {
    expect(
      defendantHasStandingVerdictAppeal(
        {
          appealEventLogs: [
            {
              id: 'prosecution_appealed',
              created: '2026-05-25T10:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.PROSECUTOR,
            },
            {
              id: 'defence_appealed',
              created: '2026-05-26T10:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.DEFENDER,
            },
          ],
        },
        'defendant_id',
      ),
    ).toBe(true)
  })

  // A later defence withdrawal must not erase a standing prosecution appeal —
  // statement-deadline bullets stay on that defendant's card.
  it('keeps the prosecution side after a later defence withdrawal', () => {
    expect(
      defendantHasStandingVerdictAppeal(
        {
          appealEventLogs: [
            {
              id: 'prosecution_appealed',
              created: '2026-05-25T10:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.PROSECUTOR,
            },
            {
              id: 'defence_appealed',
              created: '2026-05-26T10:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.DEFENDER,
            },
            {
              id: 'defence_withdrawn',
              created: '2026-05-27T10:00:00.000Z',
              eventType: AppealEventType.APPEAL_WITHDRAWN,
              defendantId: 'defendant_id',
              userRole: UserRole.DEFENDER,
            },
          ],
        },
        'defendant_id',
      ),
    ).toBe(true)
  })

  it('is false once both sides have withdrawn', () => {
    expect(
      defendantHasStandingVerdictAppeal(
        {
          appealEventLogs: [
            {
              id: 'prosecution_appealed',
              created: '2026-05-25T10:00:00.000Z',
              eventType: AppealEventType.APPEALED,
              defendantId: 'defendant_id',
              userRole: UserRole.PROSECUTOR,
            },
            {
              id: 'prosecution_withdrawn',
              created: '2026-05-28T10:00:00.000Z',
              eventType: AppealEventType.APPEAL_WITHDRAWN,
              defendantId: 'defendant_id',
              userRole: UserRole.PROSECUTOR,
            },
            {
              id: 'defence_withdrawn',
              created: '2026-05-27T10:00:00.000Z',
              eventType: AppealEventType.APPEAL_WITHDRAWN,
              defendantId: 'defendant_id',
              userRole: UserRole.DEFENDER,
            },
          ],
        },
        'defendant_id',
      ),
    ).toBe(false)
  })
})

describe('isReviewDecisionLocked', () => {
  const event = (
    eventLog: Partial<AppealEventLog> & { created: string },
  ): AppealEventLog => ({
    id: `event_${eventLog.defendantId}_${eventLog.created}`,
    eventType: AppealEventType.APPEALED,
    defendantId: 'appellant_id',
    userRole: UserRole.DEFENDER,
    ...eventLog,
  })

  const appeal = (
    appealState: AppealCaseState,
    appealEventLogs: AppealEventLog[] = [
      event({ created: '2026-05-25T10:00:00.000Z' }),
      event({
        created: '2026-05-25T11:00:00.000Z',
        defendantId: 'appealed_against_id',
        userRole: UserRole.PROSECUTOR,
      }),
    ],
  ) => ({ id: 'verdict_appeal_case_id', appealState, appealEventLogs })

  const pastReview = Object.values(AppealCaseState).filter(
    (state) =>
      state !== AppealCaseState.APPEALED && state !== AppealCaseState.WITHDRAWN,
  )

  // Once the court of appeals has the appeal the decision is made - for the
  // defendants the appeal concerns, on either side.
  it.each(pastReview)(
    'locks the decision of a defendant the appeal concerns once it is %s',
    (appealState) => {
      expect(isReviewDecisionLocked(appeal(appealState), 'appellant_id')).toBe(
        true,
      )
      expect(
        isReviewDecisionLocked(appeal(appealState), 'appealed_against_id'),
      ).toBe(true)
    },
  )

  // Locked with the others, a co-defendant the reviewer has not decided on
  // would be left undecided for good.
  it.each(pastReview)(
    'leaves the decision of a co-defendant open while the appeal is %s',
    (appealState) => {
      expect(
        isReviewDecisionLocked(appeal(appealState), 'co_defendant_id'),
      ).toBe(false)
    },
  )

  it('leaves the decision open for a defendant who withdrew their appeal', () => {
    expect(
      isReviewDecisionLocked(
        appeal(AppealCaseState.RECEIVED, [
          event({ created: '2026-05-25T10:00:00.000Z' }),
          event({
            created: '2026-05-26T10:00:00.000Z',
            eventType: AppealEventType.APPEAL_WITHDRAWN,
          }),
        ]),
        'appellant_id',
      ),
    ).toBe(false)
  })

  // The appeal is still the reviewer's to make and to take back.
  it.each([AppealCaseState.APPEALED, AppealCaseState.WITHDRAWN])(
    'locks nothing while the appeal is %s',
    (appealState) => {
      expect(isReviewDecisionLocked(appeal(appealState), 'appellant_id')).toBe(
        false,
      )
    },
  )

  it.each([undefined, null])('locks nothing without an appeal (%s)', (none) => {
    expect(isReviewDecisionLocked(none, 'appellant_id')).toBe(false)
  })
})
