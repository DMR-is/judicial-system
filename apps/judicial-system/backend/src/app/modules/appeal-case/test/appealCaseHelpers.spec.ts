import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseType,
  AppealCourtSessionType,
  AppealEventType,
  AppealRulingType,
  CaseFileCategory,
  CaseFileState,
  CaseType,
  DefenderChoice,
  InstitutionType,
  User,
  UserRole,
  VerdictAppealStatus,
} from '@judicial/judicial-system/types'

import {
  AppealCase,
  AppealEventLog,
  AppealStatementDeadline,
  AppealSummons,
  Case,
  CaseFile,
  CivilClaimant,
  Defendant,
} from '../../repository'
import {
  appellantRepresentativeNationalIds,
  canWithdrawCaseLevelAppeal,
  changesConfirmedVerdictAppealOutcome,
  currentAppealCourtSession,
  findAppealCaseOfCaseFile,
  getCaseFileDateSentToCourtOfAppeals,
  getVerdictAppealDefender,
  getVerdictAppealFilesForCourtOfAppeals,
  getVerdictAppealOutcomeOverride,
  getVerdictAppealStatementDeadlineForCourtOfAppeals,
  getVerdictAppealSummonsIssuedDate,
  hasStandingVerdictAppeal,
  isVerdictAppealDefendantMailChanged,
  isVerdictAppealOver,
  nextAppealCourtSession,
  resolveDefenceParties,
  shouldResendVerdictAppealDefendantMail,
  standingRequestCaseAppellants,
  standingVerdictAppellantIds,
  standingVerdictAppellants,
  userIsAppellant,
  userStandingRequestCaseAppeals,
  verdictAppealConcernedDefendantIds,
  verdictAppealProgress,
} from '../appealCase.helpers'

const appealed = (fields: Partial<AppealEventLog> = {}): AppealEventLog =>
  ({ eventType: AppealEventType.APPEALED, ...fields } as AppealEventLog)

const appealCaseWith = (events: AppealEventLog[]): AppealCase =>
  ({ appealEventLogs: events } as AppealCase)

const prosecutor = {
  role: UserRole.PROSECUTOR,
  nationalId: '0000000000',
  institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
} as User

const defender = (nationalId: string) =>
  ({ role: UserRole.DEFENDER, nationalId } as User)

describe('findAppealCaseOfCaseFile', () => {
  const rulingAppeal = { id: 'ruling-appeal' } as AppealCase
  const verdictAppeal = { id: 'verdict-appeal' } as AppealCase
  const rulingOrderAppeal = {
    id: 'ruling-order-appeal',
    rulingFileId: 'ruling-order',
  } as AppealCase
  const theCase = {
    appealCase: rulingAppeal,
    verdictAppealCase: verdictAppeal,
    rulingOrderAppealCases: [rulingOrderAppeal],
  } as Case

  it('finds the ruling-order appeal a file names', () => {
    expect(
      findAppealCaseOfCaseFile(theCase, {
        rulingFileId: 'ruling-order',
        category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
      } as CaseFile),
    ).toBe(rulingOrderAppeal)
  })

  // A verdict appeal is case level like the ruling appeal; its files are
  // told apart by their categories alone.
  it.each([
    CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
    CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
    CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
  ])('finds the verdict appeal for %s', (category) => {
    expect(findAppealCaseOfCaseFile(theCase, { category } as CaseFile)).toBe(
      verdictAppeal,
    )
  })

  it('falls back to the case-level ruling appeal for a kæra file', () => {
    expect(
      findAppealCaseOfCaseFile(theCase, {
        category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
      } as CaseFile),
    ).toBe(rulingAppeal)
  })
})

describe('userIsAppellant', () => {
  it('is false when the appeal case has no APPEALED event', () => {
    const theCase = { type: CaseType.INDICTMENT } as Case

    expect(userIsAppellant(theCase, appealCaseWith([]), prosecutor)).toBe(false)
  })

  describe('prosecution', () => {
    const theCase = { type: CaseType.CUSTODY } as Case

    it('is true when a prosecution APPEALED event exists', () => {
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.PROSECUTOR }),
      ])

      expect(userIsAppellant(theCase, appealCase, prosecutor)).toBe(true)
    })

    it('is false when only the defence appealed', () => {
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER }),
      ])

      expect(userIsAppellant(theCase, appealCase, prosecutor)).toBe(false)
    })
  })

  describe('request-case defence: an appeal naming no defendant', () => {
    it('is true for the current registered defendant defender', () => {
      const theCase = {
        type: CaseType.CUSTODY,
        defendants: [{ defenderNationalId: '0101010101' }],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })

    it('is false for a defender who is not registered on any defendant', () => {
      const theCase = {
        type: CaseType.CUSTODY,
        defendants: [{ defenderNationalId: '0101010101' }],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('9999999999'))).toBe(
        false,
      )
    })

    it('is true when the defender is registered on any of several defendants', () => {
      const theCase = {
        type: CaseType.CUSTODY,
        defendants: [
          { defenderNationalId: '1111111111' },
          { defenderNationalId: '0101010101' },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })
  })

  describe('request-case defence: an appeal per defendant', () => {
    const theCase = {
      type: CaseType.CUSTODY,
      defendants: [
        { id: 'defendant-1', defenderNationalId: '1111111111' },
        { id: 'defendant-2', defenderNationalId: '2222222222' },
      ],
    } as Case
    const appealCase = appealCaseWith([
      appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-1' }),
    ])

    it('is true for the defender of the defendant the appeal was filed for', () => {
      expect(userIsAppellant(theCase, appealCase, defender('1111111111'))).toBe(
        true,
      )
    })

    it('is false for the defender of another defendant', () => {
      expect(userIsAppellant(theCase, appealCase, defender('2222222222'))).toBe(
        false,
      )
    })

    it("does not make a defendant's defender an appellant on a prosecution appeal", () => {
      const prosecutionAppeal = appealCaseWith([
        appealed({ userRole: UserRole.PROSECUTOR }),
      ])

      expect(
        userIsAppellant(theCase, prosecutionAppeal, defender('1111111111')),
      ).toBe(false)
    })
  })

  describe('indictment defence (per party)', () => {
    it('is true for the current confirmed defender of a defendant that appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'defendant-id',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-id' }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })

    it('is true for the current confirmed spokesperson of a civil claimant that appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        civilClaimants: [
          {
            id: 'claimant-id',
            hasSpokesperson: true,
            isSpokespersonConfirmed: true,
            spokespersonNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({
          userRole: UserRole.DEFENDER,
          civilClaimantId: 'claimant-id',
        }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })

    it('is false when the user represents a different party than the one that appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'defendant-id',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER, defendantId: 'other-id' }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        false,
      )
    })

    // The prosecution appeals a verdict regarding a defendant, so its event
    // names the defendant too; that is not the defendant's appeal.
    it('is false for the defender of a defendant only the prosecution appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'd1',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: '1111111111',
          },
        ],
      } as Case

      expect(
        userIsAppellant(
          theCase,
          appealCaseWith([
            appealed({ userRole: UserRole.PROSECUTOR, defendantId: 'd1' }),
          ]),
          defender('1111111111'),
        ),
      ).toBe(false)
    })

    it('is false when the defender choice is not confirmed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'defendant-id',
            isDefenderChoiceConfirmed: false,
            defenderNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-id' }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        false,
      )
    })

    it('is true for the current confirmed appeal defender of a defendant that appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'defendant-id',
            isAppealDefenderConfirmed: true,
            isAppealDefenderWaived: false,
            appealDefenderNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-id' }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })

    it('is true for the current confirmed appeal spokesperson of a civil claimant that appealed', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        civilClaimants: [
          {
            id: 'claimant-id',
            hasAppealSpokesperson: true,
            isAppealSpokespersonConfirmed: true,
            appealSpokespersonNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({
          userRole: UserRole.DEFENDER,
          civilClaimantId: 'claimant-id',
        }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        true,
      )
    })

    it('is false for a waived appeal defender', () => {
      const theCase = {
        type: CaseType.INDICTMENT,
        defendants: [
          {
            id: 'defendant-id',
            isAppealDefenderConfirmed: true,
            isAppealDefenderWaived: true,
            appealDefenderNationalId: '0101010101',
          },
        ],
      } as Case
      const appealCase = appealCaseWith([
        appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-id' }),
      ])

      expect(userIsAppellant(theCase, appealCase, defender('0101010101'))).toBe(
        false,
      )
    })
  })
})

describe('appellantRepresentativeNationalIds', () => {
  it('resolves to the current defender of the appellant defendant (survives a swap)', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      // defendant appealed via an earlier defender, now represented by a new
      // one
      defendants: [{ id: 'defendant-id', defenderNationalId: 'new-defender' }],
    } as Case
    const appealCase = appealCaseWith([
      appealed({ userRole: UserRole.DEFENDER, defendantId: 'defendant-id' }),
    ])

    expect([
      ...appellantRepresentativeNationalIds(theCase, appealCase),
    ]).toEqual(['new-defender'])
  })

  it('resolves to the current spokesperson of the appellant civil claimant', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      civilClaimants: [
        { id: 'claimant-id', spokespersonNationalId: 'spokesperson' },
      ],
    } as Case
    const appealCase = appealCaseWith([
      appealed({ userRole: UserRole.DEFENDER, civilClaimantId: 'claimant-id' }),
    ])

    expect([
      ...appellantRepresentativeNationalIds(theCase, appealCase),
    ]).toEqual(['spokesperson'])
  })

  it('is empty for a prosecution appeal (no defence party on the event)', () => {
    const theCase = { type: CaseType.INDICTMENT, defendants: [] } as Case
    const appealCase = appealCaseWith([
      appealed({ userRole: UserRole.PROSECUTOR }),
    ])

    expect(appellantRepresentativeNationalIds(theCase, appealCase).size).toBe(0)
  })

  // The defendant whose verdict the prosecution appealed is the one to notify.
  it('does not treat the defendant named on a prosecution appeal as an appellant', () => {
    const theCase = {
      defendants: [{ id: 'd1', defenderNationalId: '1111111111' }],
    } as Case

    expect(
      appellantRepresentativeNationalIds(
        theCase,
        appealCaseWith([
          appealed({ userRole: UserRole.PROSECUTOR, defendantId: 'd1' }),
        ]),
      ),
    ).toEqual(new Set())
  })

  it('collects every appellant when several parties appealed', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      defendants: [
        { id: 'd1', defenderNationalId: 'defender-1' },
        { id: 'd2', defenderNationalId: 'defender-2' },
      ],
    } as Case
    const appealCase = appealCaseWith([
      appealed({ userRole: UserRole.DEFENDER, defendantId: 'd1' }),
      appealed({ userRole: UserRole.DEFENDER, defendantId: 'd2' }),
    ])

    expect(
      [...appellantRepresentativeNationalIds(theCase, appealCase)].sort(),
    ).toEqual(['defender-1', 'defender-2'])
  })
})

describe('standingVerdictAppellantIds', () => {
  const event = (
    defendantId: string,
    eventType: AppealEventType,
    created: string,
    userRole: UserRole = UserRole.DEFENDER,
  ) =>
    ({
      defendantId,
      eventType,
      created: new Date(created),
      userRole,
    } as AppealEventLog)

  // The prosecution's appeal regarding a defendant is the other side's appeal,
  // not the defendant's.
  it('does not list a defendant only the prosecution appealed', () => {
    const appealCase = appealCaseWith([
      event(
        'a',
        AppealEventType.APPEALED,
        '2026-06-04T10:00:00Z',
        UserRole.PROSECUTOR,
      ),
    ])

    expect(standingVerdictAppellantIds(appealCase)).toEqual([])
  })

  // An appeal the public prosecution office registered on a letter is the
  // defendant's appeal.
  it('lists a defendant whose appeal the public prosecution office registered', () => {
    const appealCase = appealCaseWith([
      event(
        'a',
        AppealEventType.APPEALED,
        '2026-06-04T10:00:00Z',
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      ),
    ])

    expect(standingVerdictAppellantIds(appealCase)).toEqual(['a'])
  })

  it('is empty when nothing has been appealed', () => {
    expect(standingVerdictAppellantIds(appealCaseWith([]))).toEqual([])
  })

  it('lists every defendant that appealed', () => {
    const appealCase = appealCaseWith([
      event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z'),
      event('b', AppealEventType.APPEALED, '2026-06-05T10:00:00Z'),
    ])

    expect(standingVerdictAppellantIds(appealCase).sort()).toEqual(['a', 'b'])
  })

  it('drops a defendant that withdrew', () => {
    const appealCase = appealCaseWith([
      event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z'),
      event('b', AppealEventType.APPEALED, '2026-06-05T10:00:00Z'),
      event('a', AppealEventType.APPEAL_WITHDRAWN, '2026-06-06T10:00:00Z'),
    ])

    expect(standingVerdictAppellantIds(appealCase)).toEqual(['b'])
  })

  // A defendant may appeal again while the deadline still runs, so it is the
  // latest event that decides rather than the presence of a withdrawal.
  it('keeps a defendant that appealed again after withdrawing', () => {
    const appealCase = appealCaseWith([
      event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z'),
      event('a', AppealEventType.APPEAL_WITHDRAWN, '2026-06-05T10:00:00Z'),
      event('a', AppealEventType.APPEALED, '2026-06-06T10:00:00Z'),
    ])

    expect(standingVerdictAppellantIds(appealCase)).toEqual(['a'])
  })

  it('ignores events that are not about appealing or withdrawing', () => {
    const appealCase = appealCaseWith([
      event('a', AppealEventType.APPEAL_STATEMENT_SENT, '2026-06-04T10:00:00Z'),
    ])

    expect(standingVerdictAppellantIds(appealCase)).toEqual([])
  })
})

describe('standingVerdictAppellants', () => {
  const event = (
    defendantId: string,
    eventType: AppealEventType,
    created: string,
    userRole: UserRole,
  ) =>
    ({
      defendantId,
      eventType,
      created: new Date(created),
      userRole,
    } as AppealEventLog)

  // Both sides may appeal the same defendant's verdict; each stands or falls on
  // its own events.
  it('keeps the two sides of one defendant apart', () => {
    const appealCase = appealCaseWith([
      event(
        'a',
        AppealEventType.APPEALED,
        '2026-06-04T10:00:00Z',
        UserRole.DEFENDER,
      ),
      event(
        'a',
        AppealEventType.APPEALED,
        '2026-06-05T10:00:00Z',
        UserRole.PROSECUTOR,
      ),
      event(
        'a',
        AppealEventType.APPEAL_WITHDRAWN,
        '2026-06-06T10:00:00Z',
        UserRole.DEFENDER,
      ),
    ])

    expect(standingVerdictAppellants(appealCase)).toEqual([
      { defendantId: 'a', side: 'PROSECUTION' },
    ])
    expect(hasStandingVerdictAppeal(appealCase, 'a', 'PROSECUTION')).toBe(true)
    expect(hasStandingVerdictAppeal(appealCase, 'a', 'DEFENCE')).toBe(false)
  })

  it('treats a prosecutor representative as the prosecution side', () => {
    const appealCase = appealCaseWith([
      event(
        'a',
        AppealEventType.APPEALED,
        '2026-06-04T10:00:00Z',
        UserRole.PROSECUTOR_REPRESENTATIVE,
      ),
    ])

    expect(standingVerdictAppellants(appealCase)).toEqual([
      { defendantId: 'a', side: 'PROSECUTION' },
    ])
  })

  it('ignores events without a defendant', () => {
    const appealCase = appealCaseWith([
      { eventType: AppealEventType.APPEALED, userRole: UserRole.PROSECUTOR },
    ] as AppealEventLog[])

    expect(standingVerdictAppellants(appealCase)).toEqual([])
  })
})

describe('verdict appeal progress', () => {
  // Built from the clock: whether a session or a deadline is still ahead is the
  // whole question, so fixed dates would pass until they were overtaken.
  const now = new Date()
  const daysFromNow = (days: number) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000)

  const session = (sessionType: AppealCourtSessionType, days: number) => ({
    sessionType,
    sessionDate: daysFromNow(days),
  })
  const deadline = (days: number) => ({ deadline: daysFromNow(days) })

  const appealCase = (fields: Record<string, unknown> = {}): AppealCase =>
    ({ appealState: AppealCaseState.APPEALED, ...fields } as AppealCase)

  it('is new before the appeal has been sent to the court of appeals', () => {
    expect(verdictAppealProgress(appealCase(), now)).toBe('NEW')
  })

  it('is sent once a summons has gone to the court of appeals', () => {
    expect(
      verdictAppealProgress(
        appealCase({ sentAppealSummonses: [{ id: 'summons' }] }),
        now,
      ),
    ).toBe('SENT')
  })

  it('is received once the court of appeals has numbered it', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          sentAppealSummonses: [{ id: 'summons' }],
          appealCaseNumber: '526/2026',
        }),
        now,
      ),
    ).toBe('RECEIVED')
  })

  it('is on statement deadlines while one is still running', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealCaseNumber: '526/2026',
          statementDeadlines: [deadline(-3), deadline(4)],
        }),
        now,
      ),
    ).toBe('STATEMENT_DEADLINES')
  })

  // The deadlines are a stage the appeal passes through, not a fact about it:
  // once the last one is behind, the appeal is back to having been received.
  it('falls back to received once every deadline has passed', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealCaseNumber: '526/2026',
          statementDeadlines: [deadline(-3), deadline(-2)],
        }),
        now,
      ),
    ).toBe('RECEIVED')
  })

  // A deadline is stored as the midnight its day starts on, which is already
  // behind for the whole of that day - and the party has until the day ends.
  it('counts a deadline that falls today as still running', () => {
    const startOfToday = new Date(now)
    startOfToday.setHours(0, 0, 0, 0)

    expect(
      verdictAppealProgress(
        appealCase({
          sentAppealSummonses: [{ id: 'summons' }],
          statementDeadlines: [{ deadline: startOfToday }],
        }),
        now,
      ),
    ).toBe('STATEMENT_DEADLINES')
  })

  it('counts a deadline as passed once its day is over', () => {
    const startOfYesterday = new Date(now)
    startOfYesterday.setHours(0, 0, 0, 0)
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)

    expect(
      verdictAppealProgress(
        appealCase({
          sentAppealSummonses: [{ id: 'summons' }],
          statementDeadlines: [{ deadline: startOfYesterday }],
        }),
        now,
      ),
    ).toBe('SENT')
  })

  it('is scheduled while a session is still ahead, deadlines or not', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealCaseNumber: '526/2026',
          statementDeadlines: [deadline(4)],
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, 10)],
        }),
        now,
      ),
    ).toBe('SCHEDULED')
  })

  it('does not count a session that has been held', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealCaseNumber: '526/2026',
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, -2)],
        }),
        now,
      ),
    ).toBe('RECEIVED')
  })

  // None of the stages describes a withdrawn appeal, and the leftovers of its
  // steps - a number, a session still in the calendar - would say otherwise.
  it('has no stage once the appeal is withdrawn', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealState: AppealCaseState.WITHDRAWN,
          appealCaseNumber: '526/2026',
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, 10)],
        }),
        now,
      ),
    ).toBeUndefined()
  })

  // Lists outside the court of appeals read this, and they are shown nothing
  // of how the appeal ended until its outcome is released.
  it('stays under advisement once the court has confirmed the appeal', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealState: AppealCaseState.READY_TO_COMPLETE,
          appealCaseNumber: '526/2026',
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, 10)],
        }),
        now,
      ),
    ).toBe('UNDER_ADVISEMENT')
  })

  it('is completed once the appeal itself is completed', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealState: AppealCaseState.COMPLETED,
          appealCaseNumber: '526/2026',
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, 10)],
        }),
        now,
      ),
    ).toBe('COMPLETED')
  })

  // What the court of appeals records outranks what can be read off the
  // appeal: here everything else says a session is still ahead.
  it.each([
    [VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED, 'STATEMENT_DEADLINES'],
    [VerdictAppealStatus.COURT_SESSION_SCHEDULED, 'SCHEDULED'],
    [VerdictAppealStatus.POSTPONED, 'POSTPONED'],
    [VerdictAppealStatus.UNDER_ADVISEMENT, 'UNDER_ADVISEMENT'],
    // The court's own note until the appeal's outcome is released.
    [VerdictAppealStatus.COMPLETED, 'UNDER_ADVISEMENT'],
  ])('takes the stage from the recorded status %s', (status, progress) => {
    expect(
      verdictAppealProgress(
        appealCase({
          verdictAppealStatus: status,
          appealCaseNumber: '526/2026',
          courtSessions: [session(AppealCourtSessionType.MAIN_HEARING, 10)],
          statementDeadlines: [deadline(5)],
        }),
        now,
      ),
    ).toBe(progress)
  })

  it('takes the stage from the recorded status when nothing else gives one', () => {
    expect(
      verdictAppealProgress(
        appealCase({ verdictAppealStatus: VerdictAppealStatus.POSTPONED }),
        now,
      ),
    ).toBe('POSTPONED')
  })

  it('has no stage once the appeal is withdrawn, whatever status was recorded', () => {
    expect(
      verdictAppealProgress(
        appealCase({
          appealState: AppealCaseState.WITHDRAWN,
          verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
        }),
        now,
      ),
    ).toBeUndefined()
  })

  it.each([
    [AppealCaseState.READY_TO_COMPLETE, 'UNDER_ADVISEMENT'],
    [AppealCaseState.COMPLETED, 'COMPLETED'],
  ])(
    'is taken from the appeal state %s, whatever status was recorded',
    (appealState, progress) => {
      expect(
        verdictAppealProgress(
          appealCase({
            appealState,
            verdictAppealStatus: VerdictAppealStatus.POSTPONED,
          }),
          now,
        ),
      ).toBe(progress)
    },
  )

  describe('the session to show', () => {
    const held = session(AppealCourtSessionType.PREPARATORY_HEARING, -20)
    const heldLast = session(AppealCourtSessionType.MAIN_HEARING, -5)
    const ahead = session(AppealCourtSessionType.VERDICT, 10)

    const sessionType = (fields: Record<string, unknown>) => {
      const current = currentAppealCourtSession(appealCase(fields), now)

      return typeof current === 'object' ? current.sessionType : current
    }

    it('is the next session while no status is recorded', () => {
      expect(sessionType({ courtSessions: [held, ahead] })).toBe(
        AppealCourtSessionType.VERDICT,
      )
    })

    it('is none once every session is held and no status is recorded', () => {
      expect(sessionType({ courtSessions: [held, heldLast] })).toBeUndefined()
    })

    it('is the next session while the court is calling sessions', () => {
      expect(
        sessionType({
          verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED,
          courtSessions: [held, ahead, heldLast],
        }),
      ).toBe(AppealCourtSessionType.VERDICT)
    })

    // The recorded status explains the date that has passed.
    it('is the session held last while the court is calling sessions and none is ahead', () => {
      expect(
        sessionType({
          verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED,
          courtSessions: [held, heldLast],
        }),
      ).toBe(AppealCourtSessionType.MAIN_HEARING)
    })

    it('is postponed for a postponed appeal, sessions or not', () => {
      expect(
        sessionType({
          verdictAppealStatus: VerdictAppealStatus.POSTPONED,
          courtSessions: [ahead],
        }),
      ).toBe('POSTPONED')
    })

    it.each([
      VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED,
      VerdictAppealStatus.UNDER_ADVISEMENT,
      VerdictAppealStatus.COMPLETED,
    ])('is none for an appeal recorded as %s', (status) => {
      expect(
        sessionType({ verdictAppealStatus: status, courtSessions: [ahead] }),
      ).toBeUndefined()
    })

    // Outside the court a confirmed appeal reads as one under advisement,
    // whatever status the court records on it afterwards, so its session cell
    // must read the same.
    it.each([
      VerdictAppealStatus.COMPLETED,
      VerdictAppealStatus.COURT_SESSION_SCHEDULED,
      VerdictAppealStatus.POSTPONED,
      null,
    ])(
      'is the same for a confirmed appeal recorded as %s as for one under advisement',
      (verdictAppealStatus) => {
        const underAdvisement = currentAppealCourtSession(
          appealCase({
            verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
            courtSessions: [held, ahead],
          }),
          now,
        )
        const confirmed = currentAppealCourtSession(
          appealCase({
            appealState: AppealCaseState.READY_TO_COMPLETE,
            verdictAppealStatus,
            courtSessions: [held, ahead],
          }),
          now,
        )

        expect(confirmed).toEqual(underAdvisement)
        expect(confirmed).toBeUndefined()
      },
    )

    it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
      'is none once the appeal is %s',
      (appealState) => {
        expect(
          sessionType({
            appealState,
            verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED,
            courtSessions: [ahead],
          }),
        ).toBeUndefined()
      },
    )
  })

  it.each([
    [AppealCaseState.APPEALED, false],
    [AppealCaseState.READY_TO_COMPLETE, false],
    [AppealCaseState.COMPLETED, true],
    [AppealCaseState.WITHDRAWN, true],
  ])('is over when the appeal is %s: %s', (appealState, over) => {
    expect(isVerdictAppealOver(appealCase({ appealState }))).toBe(over)
  })

  it('picks the earliest session still ahead as the next one', () => {
    const next = nextAppealCourtSession(
      appealCase({
        courtSessions: [
          session(AppealCourtSessionType.VERDICT, 30),
          session(AppealCourtSessionType.PREPARATORY_HEARING, -5),
          session(AppealCourtSessionType.MAIN_HEARING, 10),
        ],
      }),
      now,
    )

    expect(next?.sessionType).toBe(AppealCourtSessionType.MAIN_HEARING)
  })
})

describe('changesConfirmedVerdictAppealOutcome', () => {
  const confirmed = {
    verdictAppealStatus: VerdictAppealStatus.COMPLETED,
    appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
    appealRulingType: AppealRulingType.VERDICT,
    appealConclusion: 'Conclusion',
    appealRulingDate: new Date('2024-01-05T00:00:00Z'),
  } as AppealCase

  it('is no change when nothing is sent', () => {
    expect(changesConfirmedVerdictAppealOutcome(confirmed, {})).toBe(false)
  })

  it('is no change when every field is sent with the value it has', () => {
    expect(
      changesConfirmedVerdictAppealOutcome(confirmed, {
        verdictAppealStatus: VerdictAppealStatus.COMPLETED,
        appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
        appealRulingType: AppealRulingType.VERDICT,
        appealConclusion: 'Conclusion',
        // Another instance naming the same moment.
        appealRulingDate: new Date('2024-01-05T00:00:00Z'),
      }),
    ).toBe(false)
  })

  it.each([
    ['status', { verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT }],
    ['outcome', { appealRulingDecision: AppealCaseRulingDecision.CHANGED }],
    ['ruling type', { appealRulingType: AppealRulingType.RULING }],
    ['conclusion', { appealConclusion: 'Another conclusion' }],
    ['conclusion cleared', { appealConclusion: null }],
    [
      'date of conclusion',
      { appealRulingDate: new Date('2024-01-06T00:00:00Z') },
    ],
  ])('is a change when the %s differs', (_, update) => {
    expect(changesConfirmedVerdictAppealOutcome(confirmed, update)).toBe(true)
  })

  it('is a change when a field with no value on record is given one', () => {
    expect(
      changesConfirmedVerdictAppealOutcome({} as AppealCase, {
        appealConclusion: 'Conclusion',
      }),
    ).toBe(true)
  })

  it('is no change when a field with no value on record is cleared', () => {
    expect(
      changesConfirmedVerdictAppealOutcome({} as AppealCase, {
        appealConclusion: null,
      }),
    ).toBe(false)
  })
})

describe('getVerdictAppealFilesForCourtOfAppeals', () => {
  const file = (
    category: CaseFileCategory,
    fields: Partial<CaseFile> = {},
  ): CaseFile =>
    ({
      id: `${category}-${fields.defendantId ?? 'none'}`,
      category,
      state: CaseFileState.STORED_IN_RVG,
      isKeyAccessible: true,
      ...fields,
    } as CaseFile)

  const event = (
    defendantId: string,
    eventType: AppealEventType,
    created: string,
    userRole: UserRole = UserRole.DEFENDER,
  ) =>
    ({
      defendantId,
      eventType,
      created: new Date(created),
      userRole,
    } as AppealEventLog)

  const filesSent = (caseFiles: CaseFile[], events: AppealEventLog[]) =>
    getVerdictAppealFilesForCourtOfAppeals(
      { caseFiles } as Case,
      appealCaseWith(events),
    ).map((caseFile) => caseFile.id)

  it('sends the declaration files of a defendant whose appeal stands', () => {
    const declaration = file(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION, {
      defendantId: 'a',
    })
    const declarationCaseFile = file(
      CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
      { defendantId: 'a' },
    )

    expect(
      filesSent(
        [declaration, declarationCaseFile],
        [event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z')],
      ),
    ).toEqual([declaration.id, declarationCaseFile.id])
  })

  // The file was uploaded and the registration of the appeal failed.
  it('does not send the declaration of a defendant who never appealed', () => {
    expect(
      filesSent(
        [
          file(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION, {
            defendantId: 'b',
          }),
        ],
        [event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z')],
      ),
    ).toEqual([])
  })

  it('does not send the declaration of a defendant who withdrew', () => {
    expect(
      filesSent(
        [
          file(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION, {
            defendantId: 'a',
          }),
        ],
        [
          event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z'),
          event('a', AppealEventType.APPEAL_WITHDRAWN, '2026-06-05T10:00:00Z'),
        ],
      ),
    ).toEqual([])
  })

  // The prosecution's appeal regarding a defendant is not the defendant's.
  it('does not send a declaration when only the prosecution appealed', () => {
    expect(
      filesSent(
        [
          file(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION, {
            defendantId: 'a',
          }),
        ],
        [
          event(
            'a',
            AppealEventType.APPEALED,
            '2026-06-04T10:00:00Z',
            UserRole.PROSECUTOR,
          ),
        ],
      ),
    ).toEqual([])
  })

  it('does not send a declaration that names no defendant', () => {
    expect(
      filesSent(
        [file(CaseFileCategory.DEFENDANT_APPEAL_DECLARATION)],
        [event('a', AppealEventType.APPEALED, '2026-06-04T10:00:00Z')],
      ),
    ).toEqual([])
  })

  // The district court verdict is sent no matter who appealed.
  it('sends the verdict', () => {
    const verdict = file(CaseFileCategory.RULING)

    expect(filesSent([verdict], [])).toEqual([verdict.id])
  })

  // The prosecution's appeal case files belong to the appeal as a whole, so
  // they are sent no matter who appealed.
  it('sends the prosecution case files', () => {
    const prosecutionCaseFile = file(
      CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    )

    expect(filesSent([prosecutionCaseFile], [])).toEqual([
      prosecutionCaseFile.id,
    ])
  })

  it.each([
    ['deleted', { state: CaseFileState.DELETED }],
    ['missing from storage', { isKeyAccessible: false }],
  ])('does not send a prosecution case file that is %s', (_, fields) => {
    expect(
      filesSent(
        [file(CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE, fields)],
        [],
      ),
    ).toEqual([])
  })

  describe('statements', () => {
    const statementSent = (fields: Partial<AppealEventLog> = {}) =>
      ({
        eventType: AppealEventType.APPEAL_STATEMENT_SENT,
        created: new Date('2026-06-04T10:00:00Z'),
        ...fields,
      } as AppealEventLog)

    const defendantStatement = file(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      { id: 'defendant-statement', defendantId: 'a' },
    )
    const defendantStatementCaseFile = file(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
      { id: 'defendant-statement-case-file', defendantId: 'a' },
    )
    const otherDefendantStatement = file(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      { id: 'other-defendant-statement', defendantId: 'b' },
    )
    const civilClaimantStatement = file(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      { id: 'civil-claimant-statement', civilClaimantId: 'c' },
    )
    const prosecutionStatement = file(
      CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
      { id: 'prosecution-statement' },
    )
    const prosecutionStatementCaseFile = file(
      CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
      { id: 'prosecution-statement-case-file' },
    )

    it('sends the statement files of the parties that have filed', () => {
      expect(
        filesSent(
          [
            defendantStatement,
            otherDefendantStatement,
            defendantStatementCaseFile,
            civilClaimantStatement,
            prosecutionStatement,
            prosecutionStatementCaseFile,
          ],
          [
            statementSent({ civilClaimantId: 'c' }),
            statementSent({ userRole: UserRole.PROSECUTOR }),
            statementSent({ defendantId: 'a' }),
          ],
        ),
      ).toEqual([
        defendantStatement.id,
        defendantStatementCaseFile.id,
        civilClaimantStatement.id,
        prosecutionStatement.id,
        prosecutionStatementCaseFile.id,
      ])
    })

    it('sends a statement once when its party has two filing events', () => {
      expect(
        filesSent(
          [defendantStatement, defendantStatementCaseFile],
          [
            statementSent({ defendantId: 'a' }),
            statementSent({ defendantId: 'a' }),
          ],
        ),
      ).toEqual([defendantStatement.id, defendantStatementCaseFile.id])
    })

    it('keeps the statement files in the order of the case files', () => {
      const verdict = file(CaseFileCategory.RULING)

      expect(
        filesSent(
          [prosecutionStatementCaseFile, verdict, defendantStatement],
          [
            statementSent({ defendantId: 'a' }),
            statementSent({ userRole: UserRole.PROSECUTOR }),
          ],
        ),
      ).toEqual([
        prosecutionStatementCaseFile.id,
        verdict.id,
        defendantStatement.id,
      ])
    })

    it('does not send a statement whose party has not filed', () => {
      expect(filesSent([defendantStatement, prosecutionStatement], [])).toEqual(
        [],
      )
    })

    // A legacy defender event names no party and is not the prosecution's.
    it('does not send the prosecution statement for a legacy defender event', () => {
      expect(
        filesSent(
          [prosecutionStatement],
          [statementSent({ userRole: UserRole.DEFENDER })],
        ),
      ).toEqual([])
    })

    it('does not send a defence statement that names no party', () => {
      expect(
        filesSent(
          [
            file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
              id: 'unnamed-defence-statement',
            }),
          ],
          [statementSent({ userRole: UserRole.PROSECUTOR })],
        ),
      ).toEqual([])
    })

    it('does not send a prosecution statement that names a defendant', () => {
      expect(
        filesSent(
          [
            file(CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT, {
              id: 'misnamed-prosecution-statement',
              defendantId: 'a',
            }),
          ],
          [statementSent({ defendantId: 'a' })],
        ),
      ).toEqual([])
    })

    it('does not send a statement whose document is not accessible', () => {
      expect(
        filesSent(
          [{ ...defendantStatement, isKeyAccessible: false } as CaseFile],
          [statementSent({ defendantId: 'a' })],
        ),
      ).toEqual([])
    })
  })
})

describe('getCaseFileDateSentToCourtOfAppeals', () => {
  const uploaded = new Date('2026-06-01T10:00:00Z')
  const filed = new Date('2026-06-03T10:00:00Z')

  const file = (
    category: CaseFileCategory,
    fields: Partial<CaseFile> = {},
  ): CaseFile => ({ category, created: uploaded, ...fields } as CaseFile)

  const statementSent = (fields: Partial<AppealEventLog> = {}) =>
    ({
      eventType: AppealEventType.APPEAL_STATEMENT_SENT,
      created: filed,
      ...fields,
    } as AppealEventLog)

  const verdictAppeal = (events: AppealEventLog[]): AppealCase =>
    ({
      appealType: AppealCaseType.VERDICT,
      appealEventLogs: events,
    } as AppealCase)

  it.each([
    CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
  ])("dates a defendant's %s by the defendant's filing", (category) => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([statementSent({ defendantId: 'a' })]),
        file(category, { defendantId: 'a' }),
      ),
    ).toEqual(filed)
  })

  it("dates a civil claimant's statement by the civil claimant's filing", () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([statementSent({ civilClaimantId: 'c' })]),
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          civilClaimantId: 'c',
        }),
      ),
    ).toEqual(filed)
  })

  it("dates a civil claimant's statement by its own filing, not a defendant's", () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([
          statementSent({
            defendantId: 'a',
            created: new Date('2026-06-02T10:00:00Z'),
          }),
          statementSent({ civilClaimantId: 'c' }),
        ]),
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          civilClaimantId: 'c',
        }),
      ),
    ).toEqual(filed)
  })

  it.each([
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
  ])("dates the prosecution's %s by the prosecution's filing", (category) => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([
          statementSent({
            defendantId: 'a',
            created: new Date('2026-06-02T10:00:00Z'),
          }),
          statementSent({ userRole: UserRole.PROSECUTOR }),
        ]),
        file(category),
      ),
    ).toEqual(filed)
  })

  it('reads the filing as a Date when the event carries a string', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([
          statementSent({
            defendantId: 'a',
            created: filed.toISOString() as unknown as Date,
          }),
        ]),
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          defendantId: 'a',
        }),
      ),
    ).toEqual(filed)
  })

  // The statement locks at the first filing.
  it('dates a statement by the earliest filing of its party', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([
          statementSent({
            defendantId: 'a',
            created: new Date('2026-06-05T10:00:00Z'),
          }),
          statementSent({ defendantId: 'a' }),
        ]),
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          defendantId: 'a',
        }),
      ),
    ).toEqual(filed)
  })

  it('does not date a statement by another party filing', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([statementSent({ defendantId: 'b' }), statementSent()]),
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          defendantId: 'a',
        }),
      ),
    ).toBeUndefined()
  })

  // A legacy defender event names no party and is not the prosecution's.
  it('does not date a prosecution statement by a legacy defender event', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([statementSent({ userRole: UserRole.DEFENDER })]),
        file(CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT),
      ),
    ).toBeUndefined()
  })

  it('has no date for a statement whose party has not filed', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        { appealType: AppealCaseType.VERDICT } as AppealCase,
        file(CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT, {
          defendantId: 'a',
        }),
      ),
    ).toBeUndefined()
  })

  it.each([
    CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
    CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
    CaseFileCategory.RULING,
  ])('dates a verdict appeal %s by its upload', (category) => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        verdictAppeal([statementSent({ defendantId: 'a' })]),
        file(category, { defendantId: 'a' }),
      ),
    ).toEqual(uploaded)
  })

  it('dates a ruling appeal file by its upload', () => {
    expect(
      getCaseFileDateSentToCourtOfAppeals(
        {
          appealType: AppealCaseType.RULING,
          appealEventLogs: [statementSent()],
        } as AppealCase,
        file(CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT),
      ),
    ).toEqual(uploaded)
  })
})

describe('getVerdictAppealSummonsIssuedDate', () => {
  const summons = (fields: Partial<AppealSummons>): AppealSummons =>
    fields as AppealSummons

  const issuedDate = (appealSummonses?: AppealSummons[]) =>
    getVerdictAppealSummonsIssuedDate({ appealSummonses } as AppealCase)

  it('has no date when there are no summonses', () => {
    expect(issuedDate([])).toBeUndefined()
  })

  it('has no date when the summonses are not loaded', () => {
    expect(issuedDate(undefined)).toBeUndefined()
  })

  it('is the confirmed date of the one summons sent to the court', () => {
    expect(
      issuedDate([
        summons({
          confirmedDate: new Date('2026-05-20T13:00:00.000Z'),
          sentToCourtOfAppealsDate: new Date('2026-05-21T09:00:00.000Z'),
        }),
      ]),
    ).toEqual(new Date('2026-05-20T13:00:00.000Z'))
  })

  it('is the earliest confirmed date of the summonses sent to the court, whatever their order', () => {
    expect(
      issuedDate([
        summons({
          confirmedDate: new Date('2026-05-27T09:00:00.000Z'),
          sentToCourtOfAppealsDate: new Date('2026-05-28T09:00:00.000Z'),
        }),
        summons({
          confirmedDate: new Date('2026-05-20T13:00:00.000Z'),
          sentToCourtOfAppealsDate: new Date('2026-05-29T09:00:00.000Z'),
        }),
        summons({
          confirmedDate: new Date('2026-05-24T09:00:00.000Z'),
          sentToCourtOfAppealsDate: new Date('2026-05-25T09:00:00.000Z'),
        }),
      ]),
    ).toEqual(new Date('2026-05-20T13:00:00.000Z'))
  })

  it('ignores a summons that is confirmed but not sent to the court', () => {
    expect(
      issuedDate([
        summons({ confirmedDate: new Date('2026-05-18T09:00:00.000Z') }),
        summons({
          confirmedDate: new Date('2026-05-20T13:00:00.000Z'),
          sentToCourtOfAppealsDate: new Date('2026-05-21T09:00:00.000Z'),
        }),
      ]),
    ).toEqual(new Date('2026-05-20T13:00:00.000Z'))
  })

  it('ignores a summons that is sent to the court but has no confirmed date', () => {
    expect(
      issuedDate([
        summons({
          sentToCourtOfAppealsDate: new Date('2026-05-21T09:00:00.000Z'),
        }),
      ]),
    ).toBeUndefined()
  })
})

const defenderFixtures = {
  districtDefender: {
    defenderName: 'Héraðsverjandi Prófsson',
    defenderNationalId: '0000000001',
    defenderEmail: 'heradsverjandi@dummy.dd',
    defenderPhoneNumber: '0000001',
    isDefenderChoiceConfirmed: true,
  },
  appealDefender: {
    appealDefenderName: 'Áfrýjunarverjandi Prófsson',
    appealDefenderNationalId: '0000000002',
    appealDefenderEmail: 'afryjunarverjandi@dummy.dd',
    appealDefenderPhoneNumber: '0000002',
  },
}
const { districtDefender, appealDefender } = defenderFixtures
const asDefendant = (fields: Partial<Defendant>) => fields as Defendant
const districtDefenderResolved = {
  name: districtDefender.defenderName,
  nationalId: districtDefender.defenderNationalId,
  email: districtDefender.defenderEmail,
  phoneNumber: districtDefender.defenderPhoneNumber,
}
const appealDefenderResolved = {
  name: appealDefender.appealDefenderName,
  nationalId: appealDefender.appealDefenderNationalId,
  email: appealDefender.appealDefenderEmail,
  phoneNumber: appealDefender.appealDefenderPhoneNumber,
}
const unconfirmedPick = asDefendant({
  ...districtDefender,
  ...appealDefender,
  isAppealDefenderConfirmed: false,
})
const confirmedPick = asDefendant({
  ...districtDefender,
  ...appealDefender,
  isAppealDefenderConfirmed: true,
})
const unconfirmedWaiver = asDefendant({
  ...districtDefender,
  isAppealDefenderWaived: true,
  isAppealDefenderConfirmed: false,
})
const confirmedWaiver = asDefendant({
  ...districtDefender,
  isAppealDefenderWaived: true,
  isAppealDefenderConfirmed: true,
})

describe('getVerdictAppealDefender', () => {
  it('should be the district court defender while nothing is recorded for the appeal', () => {
    expect(getVerdictAppealDefender(asDefendant(districtDefender))).toEqual(
      districtDefenderResolved,
    )
  })

  // E.g. the defender the public prosecution office registered with the
  // appeal, which the court of appeals has yet to confirm.
  it('should be the district court defender while the appeal defender is not confirmed', () => {
    expect(getVerdictAppealDefender(unconfirmedPick)).toEqual(
      districtDefenderResolved,
    )
  })

  it('should be the appeal defender once it is confirmed', () => {
    expect(getVerdictAppealDefender(confirmedPick)).toEqual(
      appealDefenderResolved,
    )
  })

  it('should be the district court defender while a waiver is not confirmed', () => {
    expect(getVerdictAppealDefender(unconfirmedWaiver)).toEqual(
      districtDefenderResolved,
    )
  })

  it('should be no one once a waiver is confirmed', () => {
    expect(getVerdictAppealDefender(confirmedWaiver)).toBeUndefined()
  })

  it('should be no one when the confirmed appeal names no one', () => {
    expect(
      getVerdictAppealDefender(
        asDefendant({ ...districtDefender, isAppealDefenderConfirmed: true }),
      ),
    ).toBeUndefined()
  })

  // Waiving counsel through the digital mailbox leaves the defender columns
  // as they were.
  it('should be no one when the district court confirmed that the defendant has no defender', () => {
    expect(
      getVerdictAppealDefender(
        asDefendant({
          ...districtDefender,
          defenderChoice: DefenderChoice.WAIVE,
        }),
      ),
    ).toBeUndefined()
  })

  it('should be no one while the district court defender is not confirmed', () => {
    expect(
      getVerdictAppealDefender(
        asDefendant({ ...districtDefender, isDefenderChoiceConfirmed: false }),
      ),
    ).toBeUndefined()
    expect(
      getVerdictAppealDefender(
        asDefendant({ ...unconfirmedPick, isDefenderChoiceConfirmed: false }),
      ),
    ).toBeUndefined()
  })

  it('should be the confirmed appeal defender whatever the district court has confirmed', () => {
    expect(
      getVerdictAppealDefender(
        asDefendant({ ...confirmedPick, isDefenderChoiceConfirmed: false }),
      ),
    ).toEqual(appealDefenderResolved)
  })

  it('should be no one when no district court defender is named', () => {
    expect(
      getVerdictAppealDefender(asDefendant(appealDefender)),
    ).toBeUndefined()
  })

  it('should read empty columns and empty strings as missing', () => {
    expect(
      getVerdictAppealDefender(
        asDefendant({
          defenderName: districtDefender.defenderName,
          defenderNationalId: '',
          defenderEmail: '',
          defenderPhoneNumber: null,
          isDefenderChoiceConfirmed: true,
        } as unknown as Partial<Defendant>),
      ),
    ).toEqual({ name: districtDefender.defenderName })
    expect(
      getVerdictAppealDefender(
        asDefendant({ defenderName: '', defenderEmail: '' }),
      ),
    ).toBeUndefined()
  })
})

describe('isVerdictAppealDefendantMailChanged', () => {
  it('should not see a change when the email reads the same', () => {
    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant(districtDefender),
        asDefendant({
          ...districtDefender,
          requestedDefenderName: 'Annar Prófsson',
        }),
      ),
    ).toBe(false)
  })

  it('should not see a change of a district court defender that is not confirmed', () => {
    const unconfirmedDistrictDefender = {
      ...districtDefender,
      isDefenderChoiceConfirmed: false,
    }

    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant(unconfirmedDistrictDefender),
        asDefendant({
          ...unconfirmedDistrictDefender,
          defenderName: 'Annar Prófsson',
        }),
      ),
    ).toBe(false)
  })

  it.each([
    ['name', { defenderName: 'Annar Prófsson' }],
    ['national id', { defenderNationalId: '0000000003' }],
    ['email', { defenderEmail: 'annar@dummy.dd' }],
    ['phone number', { defenderPhoneNumber: '0000003' }],
  ])('should see a changed district court defender %s', (_, change) => {
    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant(districtDefender),
        asDefendant({ ...districtDefender, ...change }),
      ),
    ).toBe(true)
  })

  it.each([
    ['national id', { nationalId: '0000000004' }],
    ['name', { name: 'Ákærði Annarsson' }],
  ])("should see a change of the defendant's own %s", (_, change) => {
    const ownDetails = { nationalId: '0000000000', name: 'Ákærði Prófsson' }

    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant({ ...districtDefender, ...ownDetails }),
        asDefendant({ ...districtDefender, ...ownDetails, ...change }),
      ),
    ).toBe(true)
  })

  it('should not see an unconfirmed pick or waiver', () => {
    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant(districtDefender),
        unconfirmedPick,
      ),
    ).toBe(false)
    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant(districtDefender),
        unconfirmedWaiver,
      ),
    ).toBe(false)
  })

  it('should not see a change of a district court defender a confirmed appeal defender replaces', () => {
    expect(
      isVerdictAppealDefendantMailChanged(
        confirmedPick,
        asDefendant({ ...confirmedPick, defenderName: 'Annar Prófsson' }),
      ),
    ).toBe(false)
  })

  it('should not see a change from an empty column to an empty string', () => {
    expect(
      isVerdictAppealDefendantMailChanged(
        asDefendant({ ...districtDefender, name: undefined }),
        asDefendant({ ...districtDefender, name: '' }),
      ),
    ).toBe(false)
  })
})

describe('verdictAppealConcernedDefendantIds', () => {
  it('should name each defendant with a standing appeal on either side once', () => {
    const defenceAppellantId = 'defence-appellant'
    const prosecutionAppealedId = 'prosecution-appealed'
    const withdrawnId = 'withdrawn'

    expect(
      verdictAppealConcernedDefendantIds(
        appealCaseWith([
          appealed({
            defendantId: defenceAppellantId,
            userRole: UserRole.DEFENDER,
            created: new Date('2026-06-01T10:00:00Z'),
          }),
          appealed({
            defendantId: defenceAppellantId,
            userRole: UserRole.PROSECUTOR,
            created: new Date('2026-06-01T11:00:00Z'),
          }),
          appealed({
            defendantId: prosecutionAppealedId,
            userRole: UserRole.PROSECUTOR,
            created: new Date('2026-06-01T12:00:00Z'),
          }),
          appealed({
            defendantId: withdrawnId,
            userRole: UserRole.DEFENDER,
            created: new Date('2026-06-01T13:00:00Z'),
          }),
          {
            defendantId: withdrawnId,
            eventType: AppealEventType.APPEAL_WITHDRAWN,
            userRole: UserRole.DEFENDER,
            created: new Date('2026-06-02T13:00:00Z'),
          } as AppealEventLog,
        ]),
      ),
    ).toEqual([defenceAppellantId, prosecutionAppealedId])
  })
})

describe('shouldResendVerdictAppealDefendantMail', () => {
  it('should hold back an unconfirmed pick', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant(districtDefender),
        unconfirmedPick,
      ),
    ).toBe(false)
  })

  it('should hold back an unconfirmed waiver', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant(districtDefender),
        unconfirmedWaiver,
      ),
    ).toBe(false)
  })

  it('should send a confirmation of the appeal defender', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(unconfirmedPick, confirmedPick),
    ).toBe(true)
  })

  it('should send a confirmation of the waiver', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        unconfirmedWaiver,
        confirmedWaiver,
      ),
    ).toBe(true)
  })

  // A confirmed appeal defender who is the district court defender reads the
  // same, and is still the court's record once confirmed.
  it('should send a confirmation even when the email reads as before', () => {
    const sameAsDistrict = {
      appealDefenderName: districtDefender.defenderName,
      appealDefenderNationalId: districtDefender.defenderNationalId,
      appealDefenderEmail: districtDefender.defenderEmail,
      appealDefenderPhoneNumber: districtDefender.defenderPhoneNumber,
    }

    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ ...districtDefender, ...sameAsDistrict }),
        asDefendant({
          ...districtDefender,
          ...sameAsDistrict,
          isAppealDefenderConfirmed: true,
        }),
      ),
    ).toBe(true)
  })

  it('should not send a confirmation taken back', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(confirmedPick, unconfirmedPick),
    ).toBe(false)
  })

  it('should not send a confirmation taken back with a new name', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        confirmedPick,
        asDefendant({
          ...unconfirmedPick,
          appealDefenderName: 'Annar Áfrýjunarverjandi',
        }),
      ),
    ).toBe(false)
  })

  it.each([
    ['email', { appealDefenderEmail: 'annar@dummy.dd' }],
    ['phone number', { appealDefenderPhoneNumber: '0000003' }],
  ])(
    'should send a corrected %s of a confirmed appeal defender',
    (_, change) => {
      expect(
        shouldResendVerdictAppealDefendantMail(
          confirmedPick,
          asDefendant({ ...confirmedPick, ...change }),
        ),
      ).toBe(true)
    },
  )

  it('should send a change of the district court defender while nothing is confirmed', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        unconfirmedPick,
        asDefendant({ ...unconfirmedPick, defenderName: 'Annar Prófsson' }),
      ),
    ).toBe(true)
  })

  // What a new choice through the digital mailbox does: the district court's
  // confirmation goes with the defender it named.
  it('should not send a new district court defender that takes the confirmation back', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant(districtDefender),
        asDefendant({
          ...districtDefender,
          defenderName: 'Annar Prófsson',
          defenderNationalId: '0000000003',
          isDefenderChoiceConfirmed: false,
        }),
      ),
    ).toBe(false)
  })

  it('should not send a change of a district court defender that is not confirmed', () => {
    const unconfirmedDistrictDefender = {
      ...districtDefender,
      isDefenderChoiceConfirmed: false,
    }

    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant(unconfirmedDistrictDefender),
        asDefendant({
          ...unconfirmedDistrictDefender,
          defenderName: 'Annar Prófsson',
        }),
      ),
    ).toBe(false)
  })

  it('should send the district court confirming its defender', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ ...districtDefender, isDefenderChoiceConfirmed: false }),
        asDefendant(districtDefender),
      ),
    ).toBe(true)
  })

  // The district court confirming that the defendant has no defender has to
  // replace a defender the robot was told of before the confirmation was
  // taken back.
  it('should send the district court confirming no defender', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ isDefenderChoiceConfirmed: false }),
        asDefendant({ isDefenderChoiceConfirmed: true }),
      ),
    ).toBe(true)
  })

  it('should not send the district court confirming its defender while the appeal defender is confirmed', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ ...confirmedPick, isDefenderChoiceConfirmed: false }),
        confirmedPick,
      ),
    ).toBe(false)
  })

  it("should send a change of the defendant's own name with the district court confirmation taken back while the appeal defender is confirmed", () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ ...confirmedPick, name: 'Ákærði Prófsson' }),
        asDefendant({
          ...confirmedPick,
          name: 'Ákærði Annarsson',
          isDefenderChoiceConfirmed: false,
        }),
      ),
    ).toBe(true)
  })

  it('should not send a change of the district court defender while the appeal defender is confirmed', () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        confirmedPick,
        asDefendant({ ...confirmedPick, defenderName: 'Annar Prófsson' }),
      ),
    ).toBe(false)
  })

  it("should send a change of the defendant's own name", () => {
    expect(
      shouldResendVerdictAppealDefendantMail(
        asDefendant({ ...confirmedPick, name: 'Ákærði Prófsson' }),
        asDefendant({ ...confirmedPick, name: 'Ákærði Annarsson' }),
      ),
    ).toBe(true)
  })
})

describe('getVerdictAppealStatementDeadlineForCourtOfAppeals', () => {
  const defendantId = 'defendant'
  const civilClaimantId = 'civil-claimant'
  const theCase = {
    defendants: [
      { id: defendantId, name: 'Jón Prófari', nationalId: '0000000000' },
    ] as Defendant[],
    civilClaimants: [
      { id: civilClaimantId, name: 'Gunna Dæmi', nationalId: '0000000000' },
    ] as CivilClaimant[],
  } as Case
  // The row as it stands: given on the first, extended since.
  const created = new Date('2026-06-01T10:00:00.000Z')
  const modified = new Date('2026-06-08T10:00:00.000Z')
  const rowDeadline = new Date('2026-06-29T00:00:00.000Z')
  // An earlier grant, as its message carries it.
  const grantedDate = new Date('2026-06-03T10:00:00.000Z')
  const grantDeadline = new Date('2026-06-22T00:00:00.000Z')

  const row = (fields: Partial<AppealStatementDeadline> = {}) =>
    ({
      id: 'deadline',
      created,
      modified,
      deadline: rowDeadline,
      ...fields,
    } as AppealStatementDeadline)

  it('sends the prosecution its deadline with no name or national id', () => {
    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(theCase, row()),
    ).toEqual({
      id: 'deadline',
      grantedTo: 'Ákæruvaldið',
      name: undefined,
      nationalId: undefined,
      grantedDate: created,
      deadline: rowDeadline,
      extended: false,
    })
  })

  it('leaves out a name and national id the database holds as null', () => {
    const unnamed = {
      defendants: [{ id: defendantId, name: null, nationalId: null }],
    } as unknown as Case

    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(
        unnamed,
        row({ defendantId }),
      ),
    ).toEqual({
      id: 'deadline',
      grantedTo: 'Ákærði',
      name: undefined,
      nationalId: undefined,
      grantedDate: created,
      deadline: rowDeadline,
      extended: false,
    })
  })

  it('names the defendant', () => {
    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(
        theCase,
        row({ defendantId }),
      ),
    ).toEqual(
      expect.objectContaining({
        grantedTo: 'Ákærði',
        name: 'Jón Prófari',
        nationalId: '0000000000',
      }),
    )
  })

  it('names the civil claimant', () => {
    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(
        theCase,
        row({ civilClaimantId }),
      ),
    ).toEqual(
      expect.objectContaining({
        grantedTo: 'Brotaþoli',
        name: 'Gunna Dæmi',
        nationalId: '0000000000',
      }),
    )
  })

  it.each([
    ['defendant', { defendantId: 'gone' }, 'Ákærði'],
    ['civil claimant', { civilClaimantId: 'gone' }, 'Brotaþoli'],
  ])(
    'leaves out the name of a %s no longer on the case',
    (_party, fields, grantedTo) => {
      expect(
        getVerdictAppealStatementDeadlineForCourtOfAppeals(
          {} as Case,
          row(fields),
        ),
      ).toEqual(
        expect.objectContaining({
          grantedTo,
          name: undefined,
          nationalId: undefined,
        }),
      )
    },
  )

  it.each([false, true])(
    'takes the values of the grant over the row (extended: %s)',
    (extended) => {
      expect(
        getVerdictAppealStatementDeadlineForCourtOfAppeals(theCase, row(), {
          extended,
          deadline: grantDeadline,
          grantedDate,
        }),
      ).toEqual(
        expect.objectContaining({
          grantedDate,
          deadline: grantDeadline,
          extended,
        }),
      )
    },
  )

  // The robot must see every deadline as new first.
  it('sends a deadline without its grant as a first deadline, though it has been extended', () => {
    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(theCase, row(), {}),
    ).toEqual(
      expect.objectContaining({
        grantedDate: created,
        deadline: rowDeadline,
        extended: false,
      }),
    )
  })

  it('falls back to the row for an extension without its dates', () => {
    expect(
      getVerdictAppealStatementDeadlineForCourtOfAppeals(theCase, row(), {
        extended: true,
      }),
    ).toEqual(
      expect.objectContaining({
        grantedDate: modified,
        deadline: rowDeadline,
        extended: true,
      }),
    )
  })
})

describe('getVerdictAppealOutcomeOverride', () => {
  const prosecutionUser = {
    role: UserRole.PROSECUTOR,
    institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
  } as User
  const courtOfAppealsUser = {
    role: UserRole.COURT_OF_APPEALS_JUDGE,
    institution: { type: InstitutionType.COURT_OF_APPEALS },
  } as User

  const verdictAppeal = (fields: Partial<AppealCase>) =>
    ({ appealType: AppealCaseType.VERDICT, ...fields } as AppealCase)

  it.each([
    [AppealCaseState.APPEALED, undefined],
    [AppealCaseState.RECEIVED, '1/2026'],
    [AppealCaseState.WITHDRAWN, '1/2026'],
  ])(
    'leaves the state of a %s appeal alone',
    (appealState, appealCaseNumber) => {
      expect(
        getVerdictAppealOutcomeOverride(
          verdictAppeal({ appealState, appealCaseNumber }),
          prosecutionUser,
        ),
      ).not.toHaveProperty('appealState')
    },
  )

  it('presents a confirmed appeal as received', () => {
    expect(
      getVerdictAppealOutcomeOverride(
        verdictAppeal({
          appealState: AppealCaseState.READY_TO_COMPLETE,
          appealCaseNumber: '1/2026',
        }),
        prosecutionUser,
      ),
    ).toMatchObject({
      appealState: AppealCaseState.RECEIVED,
      verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
    })
  })

  it('overrides nothing for the court of appeals', () => {
    expect(
      getVerdictAppealOutcomeOverride(
        verdictAppeal({
          appealState: AppealCaseState.READY_TO_COMPLETE,
          appealCaseNumber: '1/2026',
        }),
        courtOfAppealsUser,
      ),
    ).toEqual({})
  })

  it('overrides nothing once the appeal is completed', () => {
    expect(
      getVerdictAppealOutcomeOverride(
        verdictAppeal({
          appealState: AppealCaseState.COMPLETED,
          appealCaseNumber: '1/2026',
        }),
        prosecutionUser,
      ),
    ).toEqual({})
  })
})

describe('resolveDefenceParties', () => {
  describe('request cases', () => {
    const theCase = {
      type: CaseType.CUSTODY,
      defendants: [
        { id: 'defendant-1', defenderNationalId: '1111111111' },
        { id: 'defendant-2', defenderNationalId: '2222222222' },
        { id: 'defendant-3', defenderNationalId: '1111111111' },
      ],
    } as Case

    it('resolves every defendant whose registered defender the user is', () => {
      expect(resolveDefenceParties(theCase, '1111111111')).toEqual([
        { defendantId: 'defendant-1' },
        { defendantId: 'defendant-3' },
      ])
    })

    it('resolves no party for a defence user who defends no defendant', () => {
      expect(resolveDefenceParties(theCase, '9999999999')).toEqual([])
    })
  })

  it('requires confirmation on an indictment', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: 'defendant-1',
          defenderNationalId: '1111111111',
          isDefenderChoiceConfirmed: false,
        },
      ],
      civilClaimants: [],
    } as unknown as Case

    expect(resolveDefenceParties(theCase, '1111111111')).toEqual([])
  })
})

describe("a request case's standing appellants", () => {
  const appealedAt = new Date('2026-01-10T10:00:00Z')
  const withdrawnAt = new Date('2026-01-11T10:00:00Z')
  const appealedAgainAt = new Date('2026-01-12T10:00:00Z')

  const withdrawn = (fields: Partial<AppealEventLog> = {}): AppealEventLog =>
    ({
      eventType: AppealEventType.APPEAL_WITHDRAWN,
      created: withdrawnAt,
      ...fields,
    } as AppealEventLog)
  const appealedThen = (fields: Partial<AppealEventLog> = {}) =>
    appealed({ created: appealedAt, ...fields })

  // Defendants A and B share a defender; C has a defender of its own.
  const theCase = {
    type: CaseType.CUSTODY,
    defendants: [
      { id: 'a', defenderNationalId: '1111111111' },
      { id: 'b', defenderNationalId: '1111111111' },
      { id: 'c', defenderNationalId: '2222222222' },
    ],
  } as Case

  const everyoneAppealed = [
    appealedThen({ userRole: UserRole.PROSECUTOR }),
    appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
    appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'b' }),
    appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'c' }),
  ]

  describe('standingRequestCaseAppellants', () => {
    it('lists the prosecution and each defendant that appealed', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            appealedThen({ userRole: UserRole.PROSECUTOR }),
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'c' }),
          ]),
        ),
      ).toEqual([
        { side: 'PROSECUTION' },
        { side: 'DEFENCE', defendantId: 'c' },
      ])
    })

    it('leaves out a defendant whose appeal was withdrawn', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            ...everyoneAppealed,
            withdrawn({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
          ]),
        ),
      ).toEqual([
        { side: 'PROSECUTION' },
        { side: 'DEFENCE', defendantId: 'b' },
        { side: 'DEFENCE', defendantId: 'c' },
      ])
    })

    it('leaves out the prosecution once it has withdrawn, and no defendant with it', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            ...everyoneAppealed,
            withdrawn({ userRole: UserRole.PROSECUTOR }),
          ]),
        ),
      ).toEqual([
        { side: 'DEFENCE', defendantId: 'a' },
        { side: 'DEFENCE', defendantId: 'b' },
        { side: 'DEFENCE', defendantId: 'c' },
      ])
    })

    it('reads a defence appeal naming no defendant as every defendant, less those withdrawn since', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            appealedThen({ userRole: UserRole.DEFENDER }),
            withdrawn({ userRole: UserRole.DEFENDER, defendantId: 'c' }),
          ]),
        ),
      ).toEqual([
        { side: 'DEFENCE', defendantId: 'a' },
        { side: 'DEFENCE', defendantId: 'b' },
      ])
    })

    it('counts a party that appealed again after withdrawing', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
            withdrawn({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
            appealed({
              userRole: UserRole.DEFENDER,
              defendantId: 'a',
              created: appealedAgainAt,
            }),
          ]),
        ),
      ).toEqual([{ side: 'DEFENCE', defendantId: 'a' }])
    })

    it('does not depend on the order the events arrive in', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            withdrawn({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
          ]),
        ),
      ).toEqual([])
    })

    it('lets the withdrawal decide where it carries the time of the appeal', () => {
      expect(
        standingRequestCaseAppellants(
          theCase,
          appealCaseWith([
            withdrawn({
              userRole: UserRole.DEFENDER,
              defendantId: 'a',
              created: appealedAt,
            }),
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
          ]),
        ),
      ).toEqual([])
    })
  })

  describe('userStandingRequestCaseAppeals', () => {
    it("gives a defender the standing appeals of the defendants they defend, and no one else's", () => {
      expect(
        userStandingRequestCaseAppeals(
          theCase,
          appealCaseWith(everyoneAppealed),
          defender('1111111111'),
        ),
      ).toEqual([
        { side: 'DEFENCE', defendantId: 'a' },
        { side: 'DEFENCE', defendantId: 'b' },
      ])
    })

    it("gives the prosecution its own appeal, and no defendant's", () => {
      expect(
        userStandingRequestCaseAppeals(
          theCase,
          appealCaseWith(everyoneAppealed),
          prosecutor,
        ),
      ).toEqual([{ side: 'PROSECUTION' }])
    })

    it('gives a defender nothing when only another defendant appealed', () => {
      expect(
        userStandingRequestCaseAppeals(
          theCase,
          appealCaseWith([
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'c' }),
          ]),
          defender('1111111111'),
        ),
      ).toEqual([])
    })
  })

  describe('canWithdrawCaseLevelAppeal', () => {
    it('lets a defender withdraw while the prosecution also appeals', () => {
      expect(
        canWithdrawCaseLevelAppeal(
          theCase,
          appealCaseWith(everyoneAppealed),
          defender('2222222222'),
        ),
      ).toBe(true)
    })

    it('refuses a defender whose own defendants have all withdrawn, while another still appeals', () => {
      expect(
        canWithdrawCaseLevelAppeal(
          theCase,
          appealCaseWith([
            ...everyoneAppealed,
            withdrawn({ userRole: UserRole.DEFENDER, defendantId: 'c' }),
          ]),
          defender('2222222222'),
        ),
      ).toBe(false)
    })

    it('refuses the prosecution once it has withdrawn, while a defendant still appeals', () => {
      expect(
        canWithdrawCaseLevelAppeal(
          theCase,
          appealCaseWith([
            ...everyoneAppealed,
            withdrawn({ userRole: UserRole.PROSECUTOR }),
          ]),
          prosecutor,
        ),
      ).toBe(false)
    })

    it('refuses the prosecution when only the defence appealed', () => {
      expect(
        canWithdrawCaseLevelAppeal(
          theCase,
          appealCaseWith([
            appealedThen({ userRole: UserRole.DEFENDER, defendantId: 'a' }),
          ]),
          prosecutor,
        ),
      ).toBe(false)
    })
  })
})
