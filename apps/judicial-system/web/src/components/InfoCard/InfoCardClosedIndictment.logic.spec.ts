import type { InstitutionUser } from '@judicial/judicial-system/types'
import { InstitutionType, UserRole } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
  AppealVerdictReviewDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getAppealVerdictReviewDecisionLines,
  getAppealVerdictReviewedDate,
  getAppealVerdictReviewSectionItems,
  getCourtOfAppealsMemberItems,
  isPrisonAdminOnCourtOfAppealsVerdict,
  resolveClosedIndictmentAppealCase,
  shouldShowVerdictAppealOutcome,
} from './InfoCardClosedIndictment.logic'

const courtOfAppealsJudge: InstitutionUser = {
  role: UserRole.COURT_OF_APPEALS_JUDGE,
  institution: { type: InstitutionType.COURT_OF_APPEALS },
}

const prosecutor: InstitutionUser = {
  role: UserRole.PROSECUTOR,
  institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
}

const defender: InstitutionUser = { role: UserRole.DEFENDER }

const prisonStaff: InstitutionUser = {
  role: UserRole.PRISON_SYSTEM_STAFF,
  institution: { type: InstitutionType.PRISON },
}

const prisonAdmin: InstitutionUser = {
  role: UserRole.PRISON_SYSTEM_STAFF,
  institution: { type: InstitutionType.PRISON_ADMIN },
}

const verdictAppeal = {
  appealType: AppealCaseType.VERDICT,
  appealState: AppealCaseState.READY_TO_COMPLETE,
  appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
}

describe('isPrisonAdminOnCourtOfAppealsVerdict', () => {
  const withVerdictAppeal = (appealState: AppealCaseState) =>
    ({ verdictAppealCase: { id: 'verdict-appeal', appealState } } as Pick<
      WorkingCase,
      'verdictAppealCase'
    >)
  const completed = withVerdictAppeal(AppealCaseState.COMPLETED)

  it('is true for the prison administration once the verdict appeal is completed', () => {
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(completed, prisonAdmin, true),
    ).toBe(true)
  })

  it('is false while verdict appeals are hidden', () => {
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(completed, prisonAdmin, false),
    ).toBe(false)
  })

  it.each([
    AppealCaseState.APPEALED,
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.WITHDRAWN,
  ])('is false for a verdict appeal in state %s', (appealState) => {
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(
        withVerdictAppeal(appealState),
        prisonAdmin,
        true,
      ),
    ).toBe(false)
  })

  it('is false for a case with no verdict appeal', () => {
    expect(isPrisonAdminOnCourtOfAppealsVerdict({}, prisonAdmin, true)).toBe(
      false,
    )
  })

  it('is false for anyone but the prison administration', () => {
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(completed, prisonStaff, true),
    ).toBe(false)
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(completed, prosecutor, true),
    ).toBe(false)
    expect(
      isPrisonAdminOnCourtOfAppealsVerdict(completed, undefined, true),
    ).toBe(false)
  })
})

describe('shouldShowVerdictAppealOutcome', () => {
  it.each([AppealCaseState.READY_TO_COMPLETE, AppealCaseState.COMPLETED])(
    'is true for the Court of Appeals on a verdict appeal with an outcome in state %s',
    (appealState) => {
      expect(
        shouldShowVerdictAppealOutcome(
          { ...verdictAppeal, appealState },
          courtOfAppealsJudge,
        ),
      ).toBe(true)
    },
  )

  it('is true for anyone once the appeal is completed', () => {
    const completed = {
      ...verdictAppeal,
      appealState: AppealCaseState.COMPLETED,
    }

    expect(shouldShowVerdictAppealOutcome(completed, prosecutor)).toBe(true)
    expect(shouldShowVerdictAppealOutcome(completed, undefined)).toBe(true)
  })

  it.each([
    AppealCaseState.APPEALED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.WITHDRAWN,
  ])('is false outside the Court of Appeals in state %s', (appealState) => {
    expect(
      shouldShowVerdictAppealOutcome(
        { ...verdictAppeal, appealState },
        prosecutor,
      ),
    ).toBe(false)
  })

  it('is false for prison system users also once the appeal is completed', () => {
    const completed = {
      ...verdictAppeal,
      appealState: AppealCaseState.COMPLETED,
    }

    expect(shouldShowVerdictAppealOutcome(completed, prisonAdmin)).toBe(false)
    expect(shouldShowVerdictAppealOutcome(completed, prisonStaff)).toBe(false)
  })

  it('is false outside the Court of Appeals before the appeal is completed', () => {
    expect(shouldShowVerdictAppealOutcome(verdictAppeal, prosecutor)).toBe(
      false,
    )
    expect(shouldShowVerdictAppealOutcome(verdictAppeal, undefined)).toBe(false)
  })

  it('is false before the court confirms the appeal', () => {
    expect(
      shouldShowVerdictAppealOutcome(
        { ...verdictAppeal, appealState: AppealCaseState.APPEALED },
        courtOfAppealsJudge,
      ),
    ).toBe(false)
  })

  it('is false before an outcome is recorded', () => {
    expect(
      shouldShowVerdictAppealOutcome(
        { ...verdictAppeal, appealRulingDecision: null },
        courtOfAppealsJudge,
      ),
    ).toBe(false)
  })

  it('is false for an appeal that is not a verdict appeal', () => {
    expect(
      shouldShowVerdictAppealOutcome(
        { ...verdictAppeal, appealType: AppealCaseType.RULING },
        courtOfAppealsJudge,
      ),
    ).toBe(false)
    expect(shouldShowVerdictAppealOutcome(null, courtOfAppealsJudge)).toBe(
      false,
    )
  })
})

describe('resolveClosedIndictmentAppealCase', () => {
  const caseLevel = { id: 'case-level-appeal' } as AppealCase
  const rulingOrder = { id: 'ruling-order-appeal' } as AppealCase
  const completedVerdictAppeal = {
    id: 'verdict-appeal',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.COMPLETED,
  } as AppealCase
  const explicit = { id: 'explicit-appeal' } as AppealCase

  const workingCase = {
    appealCase: caseLevel,
    rulingOrderAppealCases: [rulingOrder],
    verdictAppealCase: completedVerdictAppeal,
  } as WorkingCase

  const onlyVerdictAppeal = (appeal: AppealCase) =>
    ({ appealCase: null, verdictAppealCase: appeal } as WorkingCase)

  it('takes the appeal passed in over everything else', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        explicit,
        'ruling-order-appeal',
        prosecutor,
      ),
    ).toBe(explicit)
  })

  it('keeps an explicit null as no appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        null,
        undefined,
        prosecutor,
      ),
    ).toBeNull()
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        null,
        undefined,
        prosecutor,
      ),
    ).toBeNull()
  })

  it('takes the appeal named in the query string', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        'ruling-order-appeal',
        prosecutor,
      ),
    ).toBe(rulingOrder)
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        'verdict-appeal',
        prosecutor,
      ),
    ).toBe(completedVerdictAppeal)
  })

  it('takes the case level appeal before the verdict appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        undefined,
        prosecutor,
      ),
    ).toBe(caseLevel)
  })

  it('takes a completed verdict appeal when there is no case level appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        undefined,
        prosecutor,
      ),
    ).toBe(completedVerdictAppeal)
  })

  it.each([
    AppealCaseState.APPEALED,
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.WITHDRAWN,
  ])('gives nothing for a verdict appeal in state %s', (appealState) => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal({ ...completedVerdictAppeal, appealState }),
        undefined,
        undefined,
        prosecutor,
      ),
    ).toBeUndefined()
  })

  describe('for a defence user', () => {
    const running = {
      ...completedVerdictAppeal,
      appealState: AppealCaseState.RECEIVED,
    }
    const resolve = (theCase: WorkingCase, isIndictmentAppealEnabled = true) =>
      resolveClosedIndictmentAppealCase(
        theCase,
        undefined,
        undefined,
        defender,
        isIndictmentAppealEnabled,
      )

    it('gives the verdict appeal while it runs', () => {
      expect(resolve(onlyVerdictAppeal(running))).toBe(running)
    })

    it('gives the running verdict appeal ahead of the case level appeal', () => {
      expect(resolve({ ...workingCase, verdictAppealCase: running })).toBe(
        running,
      )
    })

    it('gives no running verdict appeal while verdict appeals are hidden', () => {
      expect(resolve(onlyVerdictAppeal(running), false)).toBeUndefined()
    })

    it('gives no withdrawn verdict appeal', () => {
      expect(
        resolve(
          onlyVerdictAppeal({
            ...completedVerdictAppeal,
            appealState: AppealCaseState.WITHDRAWN,
          }),
        ),
      ).toBeUndefined()
    })
  })

  it('gives prison staff no completed verdict appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        undefined,
        prisonStaff,
      ),
    ).toBeUndefined()
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        undefined,
        prisonStaff,
        true,
      ),
    ).toBeUndefined()
  })

  it('gives the prison administration a completed verdict appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        undefined,
        prisonAdmin,
        true,
      ),
    ).toBe(completedVerdictAppeal)
  })

  it('gives the prison administration a completed verdict appeal ahead of the case level appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        undefined,
        prisonAdmin,
        true,
      ),
    ).toBe(completedVerdictAppeal)
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        undefined,
        prisonAdmin,
      ),
    ).toBe(caseLevel)
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        'ruling-order-appeal',
        prisonAdmin,
        true,
      ),
    ).toBe(rulingOrder)
  })

  it('gives the prison administration no verdict appeal while verdict appeals are hidden', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        undefined,
        prisonAdmin,
      ),
    ).toBeUndefined()
  })

  it('gives the prison administration no verdict appeal before it is completed', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal({
          ...completedVerdictAppeal,
          appealState: AppealCaseState.READY_TO_COMPLETE,
        }),
        undefined,
        undefined,
        prisonAdmin,
        true,
      ),
    ).toBeUndefined()
  })

  it('still gives a prison system user the case level appeal', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        undefined,
        prisonStaff,
      ),
    ).toBe(caseLevel)
  })

  it('still gives a prison system user the appeal named in the query string', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        workingCase,
        undefined,
        'ruling-order-appeal',
        prisonStaff,
      ),
    ).toBe(rulingOrder)
  })

  it('gives nothing for a named appeal it cannot find', () => {
    expect(
      resolveClosedIndictmentAppealCase(
        onlyVerdictAppeal(completedVerdictAppeal),
        undefined,
        'unknown-appeal',
        prosecutor,
      ),
    ).toBeUndefined()
  })
})

describe('getCourtOfAppealsMemberItems', () => {
  const items = {
    appealCaseNumber: 'number',
    appealProsecutor: 'prosecutor',
    appealJudges: 'judges',
    appealAssistant: 'assistant',
  }

  const appealJudges = [0, 1, 2].map((displayOrder) => ({
    displayOrder,
    userId: `judge-${displayOrder}`,
  })) as AppealCase['appealJudges']

  it('lists the prosecutor of a verdict appeal before the judges and the assistant', () => {
    expect(
      getCourtOfAppealsMemberItems(
        { appealType: AppealCaseType.VERDICT, appealJudges },
        'Saksóknari Prófsdóttir',
        items,
      ),
    ).toEqual(['number', 'prosecutor', 'judges', 'assistant'])
  })

  it('leaves out the prosecutor of a verdict appeal with no prosecutor name', () => {
    expect(
      getCourtOfAppealsMemberItems(
        { appealType: AppealCaseType.VERDICT, appealJudges },
        undefined,
        items,
      ),
    ).toEqual(['number', 'judges', 'assistant'])
  })

  it('leaves out the judges until the bench is complete', () => {
    expect(
      getCourtOfAppealsMemberItems(
        { appealType: AppealCaseType.VERDICT, appealJudges: [] },
        'Saksóknari Prófsdóttir',
        items,
      ),
    ).toEqual(['number', 'prosecutor', 'assistant'])
  })

  it('keeps the order of other appeals and names no prosecutor', () => {
    expect(
      getCourtOfAppealsMemberItems(
        { appealType: AppealCaseType.RULING, appealJudges },
        'Saksóknari Prófsdóttir',
        items,
      ),
    ).toEqual(['number', 'assistant', 'judges'])
  })
})

describe('getAppealVerdictReviewDecisionLines', () => {
  it('names each defendant with the decision taken for them', () => {
    expect(
      getAppealVerdictReviewDecisionLines([
        {
          id: 'd1',
          name: 'Jón Jónsson',
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
        },
        {
          id: 'd2',
          name: 'Anna Önnudóttir',
          appealVerdictReviewDecision:
            AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
        },
      ]),
    ).toEqual([
      { defendantId: 'd1', text: 'Jón Jónsson - Una dómi' },
      {
        defendantId: 'd2',
        text: 'Anna Önnudóttir - Áfrýjunarleyfi til Hæstaréttar',
      },
    ])
  })

  it('leaves out a defendant with no decision', () => {
    expect(
      getAppealVerdictReviewDecisionLines([
        { id: 'd1', name: 'Jón Jónsson', appealVerdictReviewDecision: null },
        {
          id: 'd2',
          name: 'Anna Önnudóttir',
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
        },
      ]),
    ).toEqual([{ defendantId: 'd2', text: 'Anna Önnudóttir - Una dómi' }])
  })

  it('is empty with no defendants', () => {
    expect(getAppealVerdictReviewDecisionLines(undefined)).toEqual([])
    expect(getAppealVerdictReviewDecisionLines(null)).toEqual([])
  })
})

describe('getAppealVerdictReviewedDate', () => {
  it('is the latest decision taken', () => {
    expect(
      getAppealVerdictReviewedDate([
        {
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
          appealVerdictReviewedDate: '2026-05-20T10:00:00.000Z',
        },
        {
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
          appealVerdictReviewedDate: '2026-05-25T10:00:00.000Z',
        },
        {
          appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
          appealVerdictReviewedDate: '2026-05-22T10:00:00.000Z',
        },
      ]),
    ).toBe('2026-05-25T10:00:00.000Z')
  })

  it('ignores a date on a defendant with no decision', () => {
    expect(
      getAppealVerdictReviewedDate([
        {
          appealVerdictReviewDecision: null,
          appealVerdictReviewedDate: '2026-05-25T10:00:00.000Z',
        },
      ]),
    ).toBeUndefined()
  })

  it('is undefined when no decision has a date', () => {
    expect(
      getAppealVerdictReviewedDate([
        { appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT },
      ]),
    ).toBeUndefined()
    expect(getAppealVerdictReviewedDate(undefined)).toBeUndefined()
  })
})

describe('getAppealVerdictReviewSectionItems', () => {
  const items = {
    reviewer: 'reviewer',
    decision: (lines: { text: string }[]) =>
      `decision:${lines.map((line) => line.text).join('|')}`,
    reviewedDate: (date: string) => `date:${date}`,
  }
  const appealProsecutor = { id: 'p1', name: 'Sara Saksóknari' }
  const verdictAppealCase = {
    id: 'verdict_appeal_case_id',
    appealState: AppealCaseState.COMPLETED,
    appealEventLogs: [
      {
        id: 'event_id',
        created: '2026-05-20T10:00:00.000Z',
        eventType: AppealEventType.APPEALED,
        defendantId: 'd1',
        userRole: UserRole.DEFENDER,
      },
    ],
  } as AppealCase

  it('lists the reviewer, the decisions and the sign-off date', () => {
    expect(
      getAppealVerdictReviewSectionItems(
        {
          appealProsecutor,
          verdictAppealCase,
          defendants: [
            {
              id: 'd1',
              name: 'Jón Jónsson',
              appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
              appealVerdictReviewedDate: '2026-05-25T10:00:00.000Z',
            },
          ],
        },
        items,
      ),
    ).toEqual([
      'reviewer',
      'decision:Jón Jónsson - Una dómi',
      'date:2026-05-25T10:00:00.000Z',
    ])
  })

  // A decision stored on a co-defendant the appeal did not concern, from
  // before the decision was limited to the defendants it concerns, is not a
  // decision on the court of appeals verdict.
  it('leaves out a decision stored on a co-defendant the appeal did not concern', () => {
    expect(
      getAppealVerdictReviewSectionItems(
        {
          appealProsecutor,
          verdictAppealCase,
          defendants: [
            {
              id: 'd1',
              name: 'Jón Jónsson',
              appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
              appealVerdictReviewedDate: '2026-05-25T10:00:00.000Z',
            },
            {
              id: 'd2',
              name: 'Anna Önnudóttir',
              appealVerdictReviewDecision:
                AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
              appealVerdictReviewedDate: '2026-05-26T10:00:00.000Z',
            },
          ],
        },
        items,
      ),
    ).toEqual([
      'reviewer',
      'decision:Jón Jónsson - Una dómi',
      'date:2026-05-25T10:00:00.000Z',
    ])
  })

  it('lists only the reviewer while no decision is taken', () => {
    expect(
      getAppealVerdictReviewSectionItems(
        {
          appealProsecutor,
          verdictAppealCase,
          defendants: [{ id: 'd1', name: 'Jón Jónsson' }],
        },
        items,
      ),
    ).toEqual(['reviewer'])
  })

  it('is empty with no appeal prosecutor', () => {
    expect(
      getAppealVerdictReviewSectionItems(
        {
          appealProsecutor: null,
          verdictAppealCase,
          defendants: [
            {
              id: 'd1',
              name: 'Jón Jónsson',
              appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
              appealVerdictReviewedDate: '2026-05-25T10:00:00.000Z',
            },
          ],
        },
        items,
      ),
    ).toEqual([])
  })
})
