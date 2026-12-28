import { AppealCaseRulingDecision, AppealCaseState } from './appealCase'
import { AppealEventType } from './eventLog'
import { UserRole } from './user'
import {
  getEnforcedVerdict,
  getPendingVerdictAppealWithdrawalRequest,
  getStandingVerdictAppealEvents,
  getVerdictAppellantSide,
  isAcquittedOnVerdictInEffect,
  isAppealVerdictInEffect,
  isReviewDecisionLocked,
  isStandingVerdictAppellant,
  isVerdictAppealPastReview,
  type VerdictAppealEvent,
} from './verdictAppellant'

const event = (
  defendantId: string | null,
  eventType: AppealEventType,
  userRole: UserRole,
  created: string,
): VerdictAppealEvent => ({ defendantId, eventType, userRole, created })

describe('getVerdictAppellantSide', () => {
  it.each([UserRole.PROSECUTOR, UserRole.PROSECUTOR_REPRESENTATIVE])(
    'reads %s as the prosecution',
    (role) => {
      expect(getVerdictAppellantSide(role)).toBe('PROSECUTION')
    },
  )

  it.each([UserRole.DEFENDER, UserRole.PUBLIC_PROSECUTOR_STAFF, undefined])(
    'reads %s as the defence',
    (role) => {
      expect(getVerdictAppellantSide(role)).toBe('DEFENCE')
    },
  )
})

describe('getStandingVerdictAppealEvents', () => {
  it('returns nothing without events', () => {
    expect(getStandingVerdictAppealEvents(undefined)).toEqual([])
    expect(getStandingVerdictAppealEvents(null)).toEqual([])
  })

  it('keeps the latest appeal of each side of each defendant', () => {
    const defence = event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.DEFENDER,
      '2026-01-01T10:00:00Z',
    )
    const prosecution = event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.PROSECUTOR,
      '2026-01-02T10:00:00Z',
    )

    expect(getStandingVerdictAppealEvents([defence, prosecution])).toEqual([
      defence,
      prosecution,
    ])
  })

  it('drops a side whose latest event is a withdrawal', () => {
    const prosecution = event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.PROSECUTOR,
      '2026-01-01T10:00:00Z',
    )

    expect(
      getStandingVerdictAppealEvents([
        event(
          'd1',
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-01-01T10:00:00Z',
        ),
        event(
          'd1',
          AppealEventType.APPEAL_WITHDRAWN,
          UserRole.DEFENDER,
          '2026-01-02T10:00:00Z',
        ),
        prosecution,
      ]),
    ).toEqual([prosecution])
  })

  it('counts an appeal filed again after a withdrawal', () => {
    const appealedAgain = event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.DEFENDER,
      '2026-01-03T10:00:00Z',
    )

    expect(
      getStandingVerdictAppealEvents([
        appealedAgain,
        event(
          'd1',
          AppealEventType.APPEAL_WITHDRAWN,
          UserRole.DEFENDER,
          '2026-01-02T10:00:00Z',
        ),
        event(
          'd1',
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-01-01T10:00:00Z',
        ),
      ]),
    ).toEqual([appealedAgain])
  })

  it.each([
    ['the appeal comes first', false],
    ['the withdrawal comes first', true],
  ])(
    'lets the withdrawal decide a shared timestamp when %s',
    (_, withdrawalFirst) => {
      const appealed = event(
        'defendant-1',
        AppealEventType.APPEALED,
        UserRole.DEFENDER,
        '2026-01-01T10:00:00.000Z',
      )
      const withdrawn = event(
        'defendant-1',
        AppealEventType.APPEAL_WITHDRAWN,
        UserRole.DEFENDER,
        '2026-01-01T10:00:00.000Z',
      )

      expect(
        getStandingVerdictAppealEvents(
          withdrawalFirst ? [withdrawn, appealed] : [appealed, withdrawn],
        ),
      ).toEqual([])
    },
  )

  it('compares Date and string timestamps alike', () => {
    const withdrawn = {
      defendantId: 'd1',
      eventType: AppealEventType.APPEAL_WITHDRAWN,
      userRole: UserRole.DEFENDER,
      created: new Date('2026-01-02T10:00:00Z'),
    }

    expect(
      getStandingVerdictAppealEvents([
        event(
          'd1',
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-01-01T10:00:00Z',
        ),
        withdrawn,
      ]),
    ).toEqual([])
  })

  it('ignores events without a defendant and other event types', () => {
    expect(
      getStandingVerdictAppealEvents([
        event(
          null,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-01-01T10:00:00Z',
        ),
        event(
          'd1',
          AppealEventType.APPEAL_COMPLETED,
          UserRole.PROSECUTOR,
          '2026-01-01T10:00:00Z',
        ),
      ]),
    ).toEqual([])
  })
})

describe('isStandingVerdictAppellant', () => {
  const eventLogs = [
    event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.DEFENDER,
      '2026-01-01T10:00:00Z',
    ),
  ]

  it('is true for a defendant with a standing appeal', () => {
    expect(isStandingVerdictAppellant(eventLogs, 'd1')).toBe(true)
  })

  it('is false for a co-defendant who is not party to the appeal', () => {
    expect(isStandingVerdictAppellant(eventLogs, 'd2')).toBe(false)
  })
})

describe('isAppealVerdictInEffect', () => {
  const appealEventLogs = [
    event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.PROSECUTOR,
      '2026-01-01T10:00:00Z',
    ),
  ]

  it('is true for an appellant of a completed verdict appeal', () => {
    expect(
      isAppealVerdictInEffect(
        { appealState: AppealCaseState.COMPLETED, appealEventLogs },
        'd1',
      ),
    ).toBe(true)
  })

  it('is false for a co-defendant who is not party to the appeal', () => {
    expect(
      isAppealVerdictInEffect(
        { appealState: AppealCaseState.COMPLETED, appealEventLogs },
        'd2',
      ),
    ).toBe(false)
  })

  it.each([
    AppealCaseState.APPEALED,
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.WITHDRAWN,
  ])('is false while the appeal is %s', (appealState) => {
    expect(
      isAppealVerdictInEffect({ appealState, appealEventLogs }, 'd1'),
    ).toBe(false)
  })

  it('is false without a verdict appeal', () => {
    expect(isAppealVerdictInEffect(undefined, 'd1')).toBe(false)
    expect(isAppealVerdictInEffect(null, 'd1')).toBe(false)
  })
})

describe('isAcquittedOnVerdictInEffect', () => {
  const appealEventLogs = [
    event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.DEFENDER,
      '2026-01-01T10:00:00Z',
    ),
  ]
  const completedAppeal = {
    appealState: AppealCaseState.COMPLETED,
    appealEventLogs,
  }

  it('reads the district court record without a verdict appeal', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: undefined,
        defendantId: 'd1',
        isDistrictVerdictAcquitted: true,
        isAppealVerdictAcquitted: false,
      }),
    ).toBe(true)
  })

  it('reads the district court record while the appeal is not completed', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          appealEventLogs,
        },
        defendantId: 'd1',
        isDistrictVerdictAcquitted: true,
        isAppealVerdictAcquitted: false,
      }),
    ).toBe(true)
  })

  it('reads the court of appeals record once that verdict is in effect', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: completedAppeal,
        defendantId: 'd1',
        isDistrictVerdictAcquitted: false,
        isAppealVerdictAcquitted: true,
      }),
    ).toBe(true)
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: completedAppeal,
        defendantId: 'd1',
        isDistrictVerdictAcquitted: true,
        isAppealVerdictAcquitted: false,
      }),
    ).toBe(false)
  })

  it('is not acquitted when the court of appeals verdict has no record', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: completedAppeal,
        defendantId: 'd1',
        isDistrictVerdictAcquitted: true,
        isAppealVerdictAcquitted: undefined,
      }),
    ).toBe(false)
  })

  it('keeps the district court record for a co-defendant not party to the appeal', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: completedAppeal,
        defendantId: 'd2',
        isDistrictVerdictAcquitted: true,
        isAppealVerdictAcquitted: false,
      }),
    ).toBe(true)
  })

  it('treats a missing record as not acquitted', () => {
    expect(
      isAcquittedOnVerdictInEffect({
        verdictAppealCase: null,
        defendantId: 'd1',
        isDistrictVerdictAcquitted: null,
      }),
    ).toBe(false)
  })
})

describe('getEnforcedVerdict', () => {
  // Whether the appeal counts for a defendant is isAppealVerdictInEffect's
  // rule, tested above; these cases cover what is added on top: the send, and
  // when it happened relative to the court of appeals ruling.
  const appealCase = {
    appealState: AppealCaseState.COMPLETED,
    appealRulingDate: '2026-10-02T00:00:00.000Z',
    appealEventLogs: [
      event(
        'appellant',
        AppealEventType.APPEALED,
        UserRole.DEFENDER,
        '2026-01-01T10:00:00Z',
      ),
    ],
  }
  const sentBeforeRuling = '2026-06-10T12:00:00.000Z'
  const sentAfterRuling = '2026-11-30T12:00:00.000Z'

  it.each([
    [
      'a defendant not sent',
      appealCase,
      { id: 'appellant', isSentToPrisonAdmin: false },
      undefined,
    ],
    [
      'a co-defendant not party to the appeal',
      appealCase,
      { id: 'co-defendant', sentToPrisonAdminDate: sentAfterRuling },
      'DISTRICT_COURT',
    ],
    [
      'an appellant sent after the ruling',
      appealCase,
      { id: 'appellant', sentToPrisonAdminDate: sentAfterRuling },
      'COURT_OF_APPEALS',
    ],
    [
      'an appellant sent before the ruling',
      appealCase,
      { id: 'appellant', sentToPrisonAdminDate: sentBeforeRuling },
      'DISTRICT_COURT',
    ],
    [
      'an appellant with no send date',
      appealCase,
      { id: 'appellant', sentToPrisonAdminDate: null },
      'COURT_OF_APPEALS',
    ],
    [
      'an appellant when the ruling has no date',
      { ...appealCase, appealRulingDate: null },
      { id: 'appellant', sentToPrisonAdminDate: sentBeforeRuling },
      'COURT_OF_APPEALS',
    ],
    [
      'an appellant sent after the appeal was dismissed from the court of appeals',
      {
        ...appealCase,
        appealRulingDecision:
          AppealCaseRulingDecision.DISMISSED_FROM_COURT_OF_APPEAL,
      },
      { id: 'appellant', sentToPrisonAdminDate: sentAfterRuling },
      'DISTRICT_COURT',
    ],
    [
      'an appellant sent after the appeal was discontinued',
      {
        ...appealCase,
        appealRulingDecision: AppealCaseRulingDecision.DISCONTINUED,
      },
      { id: 'appellant', sentToPrisonAdminDate: sentAfterRuling },
      'DISTRICT_COURT',
    ],
    [
      'an appellant sent after the court of appeals changed the verdict',
      {
        ...appealCase,
        appealRulingDecision: AppealCaseRulingDecision.CHANGED,
      },
      { id: 'appellant', sentToPrisonAdminDate: sentAfterRuling },
      'COURT_OF_APPEALS',
    ],
  ])('places %s', (_, verdictAppealCase, defendant, expected) => {
    expect(
      getEnforcedVerdict(verdictAppealCase, {
        isSentToPrisonAdmin: true,
        ...defendant,
      }),
    ).toBe(expected)
  })
})

const pastReview = Object.values(AppealCaseState).filter(
  (state) =>
    state !== AppealCaseState.APPEALED && state !== AppealCaseState.WITHDRAWN,
)

describe('isVerdictAppealPastReview', () => {
  it.each(pastReview)('is past review once the appeal is %s', (appealState) => {
    expect(isVerdictAppealPastReview({ appealState })).toBe(true)
  })

  // The appeal is still the reviewer's to make and to take back.
  it.each([AppealCaseState.APPEALED, AppealCaseState.WITHDRAWN])(
    'is not past review while the appeal is %s',
    (appealState) => {
      expect(isVerdictAppealPastReview({ appealState })).toBe(false)
    },
  )

  it.each([undefined, null])(
    'is not past review without an appeal (%s)',
    (none) => {
      expect(isVerdictAppealPastReview(none)).toBe(false)
    },
  )
})

describe('isReviewDecisionLocked', () => {
  const appeal = (
    appealState: AppealCaseState,
    appealEventLogs: VerdictAppealEvent[] = [
      event(
        'appellant_id',
        AppealEventType.APPEALED,
        UserRole.DEFENDER,
        '2026-05-25T10:00:00.000Z',
      ),
      event(
        'appealed_against_id',
        AppealEventType.APPEALED,
        UserRole.PROSECUTOR,
        '2026-05-25T11:00:00.000Z',
      ),
    ],
  ) => ({ appealState, appealEventLogs })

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
          event(
            'appellant_id',
            AppealEventType.APPEALED,
            UserRole.DEFENDER,
            '2026-05-25T10:00:00.000Z',
          ),
          event(
            'appellant_id',
            AppealEventType.APPEAL_WITHDRAWN,
            UserRole.DEFENDER,
            '2026-05-26T10:00:00.000Z',
          ),
        ]),
        'appellant_id',
      ),
    ).toBe(false)
  })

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

describe('getPendingVerdictAppealWithdrawalRequest', () => {
  const appealed = event(
    'd1',
    AppealEventType.APPEALED,
    UserRole.DEFENDER,
    '2026-06-04T10:00:00.000Z',
  )
  const requested = event(
    'd1',
    AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
    UserRole.DEFENDER,
    '2026-06-09T10:00:00.000Z',
  )

  it('finds the request made on a standing appeal', () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest([appealed, requested], 'd1'),
    ).toBe(requested)
  })

  it('finds a request on an appeal the office registered', () => {
    const registered = event(
      'd1',
      AppealEventType.APPEALED,
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      '2026-06-04T10:00:00.000Z',
    )

    expect(
      getPendingVerdictAppealWithdrawalRequest([registered, requested], 'd1'),
    ).toBe(requested)
  })

  it('finds nothing where no request was made', () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest([appealed], 'd1'),
    ).toBeUndefined()
  })

  it("does not read another defendant's request", () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest(
        [
          appealed,
          event(
            'd2',
            AppealEventType.APPEALED,
            UserRole.DEFENDER,
            '2026-06-04T10:00:00.000Z',
          ),
          requested,
        ],
        'd2',
      ),
    ).toBeUndefined()
  })

  it('is over once the appeal is withdrawn', () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest(
        [
          appealed,
          requested,
          event(
            'd1',
            AppealEventType.APPEAL_WITHDRAWN,
            UserRole.PUBLIC_PROSECUTOR_STAFF,
            '2026-06-10T10:00:00.000Z',
          ),
        ],
        'd1',
      ),
    ).toBeUndefined()
  })

  it('does not carry over to an appeal filed after the withdrawal', () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest(
        [
          appealed,
          requested,
          event(
            'd1',
            AppealEventType.APPEAL_WITHDRAWN,
            UserRole.PUBLIC_PROSECUTOR_STAFF,
            '2026-06-10T10:00:00.000Z',
          ),
          event(
            'd1',
            AppealEventType.APPEALED,
            UserRole.DEFENDER,
            '2026-06-11T10:00:00.000Z',
          ),
        ],
        'd1',
      ),
    ).toBeUndefined()
  })

  it("is not answered by the prosecution's appeal alone", () => {
    expect(
      getPendingVerdictAppealWithdrawalRequest(
        [
          event(
            'd1',
            AppealEventType.APPEALED,
            UserRole.PROSECUTOR,
            '2026-06-04T10:00:00.000Z',
          ),
          requested,
        ],
        'd1',
      ),
    ).toBeUndefined()
  })
})
