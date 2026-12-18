import {
  AppealCaseState,
  AppealCaseType,
  AppealDecisionPartyRole,
  CaseAppealDecision,
  getAppealJudges,
  getAppealJudgeUserIds,
  getOrderedAppealJudges,
  getPresidingAppealJudge,
  getRequestCaseDefendantAppealDecision,
  getRequestCaseInCourtAppellantDefendantIds,
  hasAllAppealJudges,
  hasAllRequestCaseAppealDecisions,
  isSameAppealBench,
  isVerdictAppealConfirmed,
} from './appealCase'

const anna = { id: 'anna', name: 'Anna' }
const bjorn = { id: 'bjorn', name: 'Björn' }
const dora = { id: 'dora', name: 'Dóra' }
const einar = { id: 'einar', name: 'Einar' }

const bench = {
  appealJudges: [
    { displayOrder: 2, userId: dora.id, user: dora },
    { displayOrder: 0, userId: anna.id, user: anna },
    { displayOrder: 1, userId: bjorn.id, user: bjorn },
  ],
}

describe('getOrderedAppealJudges', () => {
  it('orders the rows by display order', () => {
    expect(getOrderedAppealJudges(bench).map((judge) => judge.userId)).toEqual([
      'anna',
      'bjorn',
      'dora',
    ])
  })

  it('drops empty rows and copes with a missing bench', () => {
    expect(getOrderedAppealJudges({ appealJudges: [null] })).toEqual([])
    expect(getOrderedAppealJudges({ appealJudges: null })).toEqual([])
    expect(getOrderedAppealJudges(undefined)).toEqual([])
    expect(getOrderedAppealJudges(null)).toEqual([])
  })
})

describe('getAppealJudges', () => {
  it('returns the judges in bench order', () => {
    expect(getAppealJudges(bench)).toEqual([anna, bjorn, dora])
  })

  it('skips rows whose user is not loaded', () => {
    expect(
      getAppealJudges({
        appealJudges: [
          { displayOrder: 0, userId: anna.id },
          { displayOrder: 1, userId: bjorn.id, user: bjorn },
        ],
      }),
    ).toEqual([bjorn])
  })
})

describe('getPresidingAppealJudge', () => {
  it('is the judge at display order 0', () => {
    expect(getPresidingAppealJudge(bench)).toEqual(anna)
  })

  it('is undefined without a bench', () => {
    expect(getPresidingAppealJudge({ appealJudges: [] })).toBeUndefined()
    expect(getPresidingAppealJudge(undefined)).toBeUndefined()
  })
})

describe('getAppealJudgeUserIds', () => {
  it('reads the user id of each row in bench order', () => {
    expect(getAppealJudgeUserIds(bench)).toEqual(['anna', 'bjorn', 'dora'])
  })

  it('falls back to the loaded user', () => {
    expect(
      getAppealJudgeUserIds({
        appealJudges: [
          { displayOrder: 1, user: bjorn },
          { displayOrder: 0, user: anna },
          { displayOrder: 2 },
        ],
      }),
    ).toEqual(['anna', 'bjorn'])
  })
})

describe('isSameAppealBench', () => {
  it('is true for the same judges in the same order', () => {
    expect(isSameAppealBench(['anna', 'bjorn'], ['anna', 'bjorn'])).toBe(true)
    expect(isSameAppealBench([], [])).toBe(true)
  })

  it('is false when a judge differs, is missing or presides instead', () => {
    expect(isSameAppealBench(['anna', 'bjorn'], ['anna', 'dora'])).toBe(false)
    expect(isSameAppealBench(['anna', 'bjorn'], ['anna'])).toBe(false)
    expect(isSameAppealBench(['anna', 'bjorn'], ['bjorn', 'anna'])).toBe(false)
  })
})

describe('hasAllAppealJudges', () => {
  it('is true for a bench of three or more', () => {
    expect(hasAllAppealJudges(bench)).toBe(true)
    expect(
      hasAllAppealJudges({
        appealJudges: [
          ...bench.appealJudges,
          { displayOrder: 3, userId: einar.id, user: einar },
        ],
      }),
    ).toBe(true)
  })

  it('counts rows, not loaded users', () => {
    expect(
      hasAllAppealJudges({
        appealJudges: [
          { userId: anna.id },
          { userId: bjorn.id },
          { userId: dora.id },
        ],
      }),
    ).toBe(true)
  })

  it('is false for fewer than three', () => {
    expect(
      hasAllAppealJudges({ appealJudges: bench.appealJudges.slice(0, 2) }),
    ).toBe(false)
    expect(hasAllAppealJudges({ appealJudges: [] })).toBe(false)
    expect(hasAllAppealJudges(undefined)).toBe(false)
  })
})

describe('isVerdictAppealConfirmed', () => {
  it.each([
    [AppealCaseState.APPEALED, false],
    [AppealCaseState.RECEIVED, false],
    [AppealCaseState.READY_TO_COMPLETE, true],
    [AppealCaseState.COMPLETED, true],
    [AppealCaseState.WITHDRAWN, false],
  ])('is %s -> %s for a verdict appeal', (appealState, expected) => {
    expect(
      isVerdictAppealConfirmed({
        appealType: AppealCaseType.VERDICT,
        appealState,
      }),
    ).toBe(expected)
  })

  it.each([AppealCaseState.READY_TO_COMPLETE, AppealCaseState.COMPLETED])(
    'is false for a ruling appeal that is %s',
    (appealState) => {
      expect(
        isVerdictAppealConfirmed({
          appealType: AppealCaseType.RULING,
          appealState,
        }),
      ).toBe(false)
    },
  )

  it('is false for an appeal that does not carry its type', () => {
    expect(
      isVerdictAppealConfirmed({ appealState: AppealCaseState.COMPLETED }),
    ).toBe(false)
    expect(
      isVerdictAppealConfirmed({
        appealType: null,
        appealState: AppealCaseState.READY_TO_COMPLETE,
      }),
    ).toBe(false)
  })

  it('is false without an appeal', () => {
    expect(isVerdictAppealConfirmed(undefined)).toBe(false)
    expect(isVerdictAppealConfirmed(null)).toBe(false)
  })
})

describe('getRequestCaseDefendantAppealDecision', () => {
  const collective = {
    rulingFileId: null,
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    defendantId: null,
    decision: CaseAppealDecision.ACCEPT,
  }
  const own = {
    rulingFileId: null,
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    defendantId: 'd1',
    decision: CaseAppealDecision.APPEAL,
  }
  const rulingOrder = {
    rulingFileId: 'r1',
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    defendantId: 'd2',
    decision: CaseAppealDecision.APPEAL,
  }
  const prosecutor = {
    rulingFileId: null,
    partyRole: AppealDecisionPartyRole.PROSECUTOR,
    defendantId: null,
    decision: CaseAppealDecision.POSTPONE,
  }

  it("prefers the defendant's own row over the collective one", () => {
    expect(getRequestCaseDefendantAppealDecision([collective, own], 'd1')).toBe(
      own,
    )
  })

  it('falls back to the collective row for a defendant without its own', () => {
    expect(getRequestCaseDefendantAppealDecision([own, collective], 'd2')).toBe(
      collective,
    )
  })

  it('ignores ruling-order and prosecutor rows', () => {
    expect(
      getRequestCaseDefendantAppealDecision([rulingOrder, prosecutor], 'd2'),
    ).toBeUndefined()
  })

  it("does not read another defendant's row", () => {
    expect(getRequestCaseDefendantAppealDecision([own], 'd2')).toBeUndefined()
  })
})

describe('hasAllRequestCaseAppealDecisions', () => {
  const prosecutor = {
    partyRole: AppealDecisionPartyRole.PROSECUTOR,
    decision: CaseAppealDecision.ACCEPT,
  }
  const defendant = (defendantId: string | null, decision?: string) => ({
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    defendantId,
    decision,
  })
  const defendants = [{ id: 'd1' }, { id: 'd2' }]

  it('is true when the prosecutor and every defendant have a decision', () => {
    expect(
      hasAllRequestCaseAppealDecisions(
        [
          prosecutor,
          defendant('d1', CaseAppealDecision.APPEAL),
          defendant('d2', CaseAppealDecision.POSTPONE),
        ],
        defendants,
      ),
    ).toBe(true)
  })

  it('lets a collective decision stand for a defendant without its own', () => {
    expect(
      hasAllRequestCaseAppealDecisions(
        [
          prosecutor,
          defendant('d1', CaseAppealDecision.APPEAL),
          defendant(null, CaseAppealDecision.ACCEPT),
        ],
        defendants,
      ),
    ).toBe(true)
  })

  it('is false while a defendant has no decision', () => {
    expect(
      hasAllRequestCaseAppealDecisions(
        [prosecutor, defendant('d1', CaseAppealDecision.APPEAL)],
        defendants,
      ),
    ).toBe(false)
  })

  it('does not count a row that only holds an announcement', () => {
    expect(
      hasAllRequestCaseAppealDecisions(
        [
          prosecutor,
          defendant('d1', CaseAppealDecision.APPEAL),
          defendant('d2'),
        ],
        defendants,
      ),
    ).toBe(false)
  })

  it('is false without a prosecutor decision', () => {
    expect(
      hasAllRequestCaseAppealDecisions(
        [defendant(null, CaseAppealDecision.ACCEPT)],
        defendants,
      ),
    ).toBe(false)
  })

  it('is false for a case with no defendants', () => {
    expect(hasAllRequestCaseAppealDecisions([prosecutor], [])).toBe(false)
  })
})

describe('getRequestCaseInCourtAppellantDefendantIds', () => {
  const defendant = (defendantId: string | null, decision: string) => ({
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    defendantId,
    decision,
  })
  const defendants = [{ id: 'd1' }, { id: 'd2' }]

  it('names the defendants whose decision is to appeal', () => {
    expect(
      getRequestCaseInCourtAppellantDefendantIds(
        [
          defendant('d1', CaseAppealDecision.ACCEPT),
          defendant('d2', CaseAppealDecision.APPEAL),
        ],
        defendants,
      ),
    ).toEqual(['d2'])
  })

  // A collective appeal no longer counts for a defendant that has since been
  // given a decision of its own.
  it('reads a collective appeal only for defendants without their own row', () => {
    expect(
      getRequestCaseInCourtAppellantDefendantIds(
        [
          defendant(null, CaseAppealDecision.APPEAL),
          defendant('d1', CaseAppealDecision.ACCEPT),
        ],
        defendants,
      ),
    ).toEqual(['d2'])
  })
})
