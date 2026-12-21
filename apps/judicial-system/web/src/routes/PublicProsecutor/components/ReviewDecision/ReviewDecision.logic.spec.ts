import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  IndictmentCaseReviewDecision,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getChangedReviewDecisions,
  getDefendantsOpenToReview,
  getReviewDecisionLabel,
  isLateVerdictAppeal,
} from './ReviewDecision.logic'

describe('getChangedReviewDecisions', () => {
  const defendants: Defendant[] = [
    { id: 'a', indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL },
    { id: 'b', indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT },
    { id: 'c', indictmentReviewDecision: null },
  ]

  it('returns the defendants whose decision differs from the original', () => {
    const changed = getChangedReviewDecisions(defendants, {
      a: null,
      b: IndictmentCaseReviewDecision.ACCEPT,
      c: null,
    })

    expect(changed.map((d) => d.id)).toEqual(['a'])
  })

  it('treats a changed decision as changed, not only a first one', () => {
    const changed = getChangedReviewDecisions(defendants, {
      a: IndictmentCaseReviewDecision.ACCEPT,
      b: IndictmentCaseReviewDecision.APPEAL,
    })

    expect(changed.map((d) => d.id)).toEqual(['a', 'b'])
  })

  it('never returns a defendant with no decision', () => {
    expect(
      getChangedReviewDecisions(defendants, {
        c: IndictmentCaseReviewDecision.ACCEPT,
      }),
    ).not.toContainEqual(expect.objectContaining({ id: 'c' }))
  })

  it('returns nothing when nothing changed', () => {
    expect(
      getChangedReviewDecisions(defendants, {
        a: IndictmentCaseReviewDecision.APPEAL,
        b: IndictmentCaseReviewDecision.ACCEPT,
        c: null,
      }),
    ).toEqual([])
    expect(getChangedReviewDecisions(undefined, {})).toEqual([])
  })
})

describe('getReviewDecisionLabel', () => {
  it('should read as the radio the reviewer picked', () => {
    expect(
      getReviewDecisionLabel(IndictmentCaseReviewDecision.APPEAL, false),
    ).toBe('Áfrýja héraðsdómi til Landsréttar')
    expect(
      getReviewDecisionLabel(IndictmentCaseReviewDecision.ACCEPT, false),
    ).toBe('Una héraðsdómi')
  })

  it('should say kæra rather than áfrýjun for a fine', () => {
    expect(
      getReviewDecisionLabel(IndictmentCaseReviewDecision.APPEAL, true),
    ).toBe('Kæra viðurlagaákvörðun til Landsréttar')
    expect(
      getReviewDecisionLabel(IndictmentCaseReviewDecision.ACCEPT, true),
    ).toBe('Una viðurlagaákvörðun')
  })
})

describe('isLateVerdictAppeal', () => {
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

  const appeals: Defendant = {
    id: 'appeals',
    indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
  }
  const accepts: Defendant = {
    id: 'accepts',
    indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
  }

  it('should be late when an appeal is made after the deadline', () => {
    expect(isLateVerdictAppeal([appeals], past)).toBe(true)
  })

  it('should not be late while the deadline still runs', () => {
    expect(isLateVerdictAppeal([appeals], future)).toBe(false)
  })

  // The deadline is the prosecution's to appeal by; accepting is never late.
  it('should not be late when no appeal is being made', () => {
    expect(isLateVerdictAppeal([accepts], past)).toBe(false)
  })

  it('should not be late without a deadline to be late for', () => {
    expect(isLateVerdictAppeal([appeals], null)).toBe(false)
  })
})

describe('getDefendantsOpenToReview', () => {
  const { ACCEPT, APPEAL } = IndictmentCaseReviewDecision
  const appellant: Defendant = {
    id: 'appellant',
    indictmentReviewDecision: null,
  }
  const undecided: Defendant = {
    id: 'undecided',
    indictmentReviewDecision: null,
  }
  const accepted: Defendant = {
    id: 'accepted',
    indictmentReviewDecision: ACCEPT,
  }
  const defendants = [appellant, undecided, accepted]
  const loaded = { appellant: null, undecided: null, accepted: ACCEPT }
  const appeal = (appealState: AppealCaseState) => ({
    appealState,
    appealEventLogs: [
      {
        id: 'event_id',
        created: '2026-05-25T10:00:00.000Z',
        eventType: AppealEventType.APPEALED,
        defendantId: 'appellant',
        userRole: UserRole.DEFENDER,
      },
    ],
  })

  // Accepting is the one choice a co-defendant has left once the court of
  // appeals has the appeal, so one already accepted has nothing to change.
  it.each([
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.COMPLETED,
  ])('leaves only the undecided co-defendant open once it is %s', (state) => {
    expect(
      getDefendantsOpenToReview(defendants, appeal(state), loaded),
    ).toEqual([undecided])
  })

  // Picking the decision on the page does not settle the defendant before it
  // is confirmed.
  it('asks the decision the page loaded with', () => {
    expect(
      getDefendantsOpenToReview(
        [appellant, { ...undecided, indictmentReviewDecision: ACCEPT }],
        appeal(AppealCaseState.RECEIVED),
        loaded,
      ).map((d) => d.id),
    ).toEqual(['undecided'])
  })

  it.each([AppealCaseState.APPEALED, AppealCaseState.WITHDRAWN])(
    'leaves everyone open while the appeal is %s',
    (state) => {
      expect(
        getDefendantsOpenToReview(defendants, appeal(state), {
          ...loaded,
          appellant: APPEAL,
        }),
      ).toEqual(defendants)
    },
  )

  it('leaves everyone open without a verdict appeal', () => {
    expect(getDefendantsOpenToReview(defendants, null, loaded)).toEqual(
      defendants,
    )
  })
})
