import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  AppealRulingType,
  AppealVerdictReviewDecision,
  CaseIndictmentRulingDecision,
  InstitutionType,
  ServiceRequirement,
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getAppealVerdictReviewCards,
  getAppealVerdictReviewDeadlineText,
  getAppealVerdictReviewDecisionLabel,
  getAppealVerdictReviewDecisions,
  getAppealVerdictReviewHeading,
  getAppealVerdictTitle,
  getChangedAppealVerdictReviewDecisions,
  getDefendantsKeepingDistrictCourtVerdict,
  getDefendantsRequiringAppealVerdictReview,
  isAppealVerdictReader,
  isAppealVerdictReviewer,
  isAppealVerdictReviewMissing,
  wasAppealVerdictReviewed,
} from './AppealVerdictReview.logic'

const { ACCEPT, REQUEST_LEAVE_TO_APPEAL } = AppealVerdictReviewDecision

const defendant = (
  id: string,
  appealVerdictReviewDecision?: AppealVerdictReviewDecision | null,
): Defendant => ({ id, appealVerdictReviewDecision })

// A prosecutor at the public prosecutor's office, and users who are not.
const publicProsecutionUser = {
  role: UserRole.PROSECUTOR,
  institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
} as User

const otherUsers: [string, User | undefined][] = [
  [
    'a prosecutor at another office',
    {
      role: UserRole.PROSECUTOR,
      institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
    } as User,
  ],
  [
    'the office staff',
    {
      role: UserRole.PUBLIC_PROSECUTOR_STAFF,
      institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
    } as User,
  ],
]

describe('isAppealVerdictReader', () => {
  const completed = { id: 'appeal', appealState: AppealCaseState.COMPLETED }

  it('is any prosecutor at the office once the verdict appeal is completed', () => {
    expect(
      isAppealVerdictReader(
        { verdictAppealCase: completed },
        publicProsecutionUser,
      ),
    ).toBe(true)
  })

  it.each(
    Object.values(AppealCaseState).filter(
      (state) => state !== AppealCaseState.COMPLETED,
    ),
  )('is nobody while the verdict appeal is %s', (appealState) => {
    expect(
      isAppealVerdictReader(
        { verdictAppealCase: { id: 'appeal', appealState } },
        publicProsecutionUser,
      ),
    ).toBe(false)
  })

  it.each([...otherUsers, ['no user', undefined]])('is not %s', (_, user) => {
    expect(
      isAppealVerdictReader(
        { verdictAppealCase: completed },
        user as User | undefined,
      ),
    ).toBe(false)
  })
})

describe('isAppealVerdictReviewer', () => {
  const user = { id: 'appeal_prosecutor_id' }
  const completed = { id: 'appeal', appealState: AppealCaseState.COMPLETED }

  it('is the appeal prosecutor once the verdict appeal is completed', () => {
    expect(
      isAppealVerdictReviewer(
        { appealProsecutor: user, verdictAppealCase: completed },
        user,
      ),
    ).toBe(true)
  })

  it.each(
    Object.values(AppealCaseState).filter(
      (state) => state !== AppealCaseState.COMPLETED,
    ),
  )('is nobody while the verdict appeal is %s', (appealState) => {
    expect(
      isAppealVerdictReviewer(
        {
          appealProsecutor: user,
          verdictAppealCase: { id: 'appeal', appealState },
        },
        user,
      ),
    ).toBe(false)
  })

  it('is not another user', () => {
    expect(
      isAppealVerdictReviewer(
        { appealProsecutor: user, verdictAppealCase: completed },
        { id: 'another_id' },
      ),
    ).toBe(false)
  })

  // Neither side having an id must not read as the two being the same.
  it('is nobody when the case has no appeal prosecutor or there is no user', () => {
    expect(
      isAppealVerdictReviewer(
        { appealProsecutor: null, verdictAppealCase: completed },
        undefined,
      ),
    ).toBe(false)
    expect(
      isAppealVerdictReviewer(
        { appealProsecutor: user, verdictAppealCase: completed },
        undefined,
      ),
    ).toBe(false)
  })

  it('is nobody on a case without a verdict appeal', () => {
    expect(isAppealVerdictReviewer({ appealProsecutor: user }, user)).toBe(
      false,
    )
  })
})

// A completed verdict appeal with the named defendants standing as
// appellants: the defence side for the first of a pair, the prosecution side
// where the test says so.
const appealed = (
  defendantId: string,
  userRole = UserRole.DEFENDER,
  created = '2026-05-25T10:00:00.000Z',
) => ({
  id: `${defendantId}_${userRole}_${created}`,
  eventType: AppealEventType.APPEALED,
  defendantId,
  userRole,
  created,
})

const completedAppeal = (
  appealEventLogs: ReturnType<typeof appealed>[],
  appealState = AppealCaseState.COMPLETED,
) => ({ id: 'appeal', appealState, appealEventLogs })

describe('the defendants of each round once the court of appeals has ruled', () => {
  const dismissed = {
    ...defendant('dismissed'),
    indictmentCancelledOrDismissedState: {
      type: CaseIndictmentRulingDecision.DISMISSAL,
      time: '2020-09-16T19:50:08.033Z',
    },
  }
  const appellant = defendant('appellant')
  const appealedAgainst = defendant('appealed_against')
  const coDefendant = defendant('co_defendant')
  const withdrew = defendant('withdrew')
  const defendants = [
    appellant,
    appealedAgainst,
    coDefendant,
    withdrew,
    dismissed,
  ]
  const verdictAppealCase = completedAppeal([
    appealed('appellant'),
    appealed('appealed_against', UserRole.PROSECUTOR),
    appealed('withdrew'),
    {
      ...appealed('withdrew', UserRole.DEFENDER, '2026-05-26T10:00:00.000Z'),
      eventType: AppealEventType.APPEAL_WITHDRAWN,
    },
    // No verdict, whatever the appeal says of them.
    appealed('dismissed'),
  ])

  it('decides on the court of appeals verdict for the defendants the appeal concerned', () => {
    expect(
      getDefendantsRequiringAppealVerdictReview(defendants, verdictAppealCase),
    ).toEqual([appellant, appealedAgainst])
  })

  // A withdrawn appeal is no appeal: the defendant is back with the district
  // court verdict, like one who never appealed.
  it('leaves everyone else with a verdict in the district court round', () => {
    expect(
      getDefendantsKeepingDistrictCourtVerdict(defendants, verdictAppealCase),
    ).toEqual([coDefendant, withdrew])
  })

  it.each(
    Object.values(AppealCaseState).filter(
      (state) => state !== AppealCaseState.COMPLETED,
    ),
  )(
    'has everyone in the district court round while the appeal is %s',
    (appealState) => {
      const appeal = completedAppeal(
        verdictAppealCase.appealEventLogs,
        appealState,
      )

      expect(
        getDefendantsRequiringAppealVerdictReview(defendants, appeal),
      ).toEqual([])
      expect(
        getDefendantsKeepingDistrictCourtVerdict(defendants, appeal),
      ).toEqual([appellant, appealedAgainst, coDefendant, withdrew])
    },
  )

  it.each([undefined, null])(
    'has everyone in the district court round on a case with no verdict appeal (%s)',
    (noAppeal) => {
      expect(
        getDefendantsRequiringAppealVerdictReview(defendants, noAppeal),
      ).toEqual([])
      expect(
        getDefendantsKeepingDistrictCourtVerdict(defendants, noAppeal),
      ).toEqual([appellant, appealedAgainst, coDefendant, withdrew])
    },
  )

  it.each([undefined, null])('has none for %s defendants', (none) => {
    expect(
      getDefendantsRequiringAppealVerdictReview(none, verdictAppealCase),
    ).toEqual([])
    expect(
      getDefendantsKeepingDistrictCourtVerdict(none, verdictAppealCase),
    ).toEqual([])
  })
})

describe('getChangedAppealVerdictReviewDecisions', () => {
  it('keeps the defendants whose decision was set or changed', () => {
    const set = defendant('set', ACCEPT)
    const changed = defendant('changed', REQUEST_LEAVE_TO_APPEAL)
    const defendants = [
      set,
      changed,
      defendant('same', ACCEPT),
      defendant('undecided', null),
      defendant('unknown'),
    ]

    expect(
      getChangedAppealVerdictReviewDecisions(defendants, {
        set: null,
        changed: ACCEPT,
        same: ACCEPT,
        undecided: null,
      }),
    ).toEqual([set, changed])
  })

  it('reads the decisions the page loaded with off the defendants', () => {
    expect(
      getAppealVerdictReviewDecisions([
        defendant('a', ACCEPT),
        defendant('b', null),
      ]),
    ).toEqual({ a: ACCEPT, b: null })
  })
})

describe('isAppealVerdictReviewMissing', () => {
  it('is missing while any defendant lacks a decision', () => {
    expect(
      isAppealVerdictReviewMissing([defendant('a', ACCEPT), defendant('b')]),
    ).toBe(true)
    expect(isAppealVerdictReviewMissing([defendant('a', ACCEPT)])).toBe(false)
  })
})

describe('wasAppealVerdictReviewed', () => {
  it('was reviewed when every defendant had a decision on load', () => {
    const defendants = [defendant('a'), defendant('b')]

    expect(
      wasAppealVerdictReviewed(defendants, {
        a: ACCEPT,
        b: REQUEST_LEAVE_TO_APPEAL,
      }),
    ).toBe(true)
    expect(wasAppealVerdictReviewed(defendants, { a: ACCEPT, b: null })).toBe(
      false,
    )
    expect(wasAppealVerdictReviewed(defendants, {})).toBe(false)
  })

  it('was not reviewed when there is nobody to decide on', () => {
    expect(wasAppealVerdictReviewed([], {})).toBe(false)
  })
})

describe('getAppealVerdictReviewDecisionLabel', () => {
  const { VERDICT, RULING } = AppealRulingType

  it.each([
    [ACCEPT, VERDICT, 'long', 'Una Landsréttardómi'],
    [
      REQUEST_LEAVE_TO_APPEAL,
      VERDICT,
      'long',
      'Áfrýjunarleyfi til Hæstaréttar',
    ],
    // The short form leaves the court out.
    [ACCEPT, VERDICT, 'short', 'Una dómi'],
    [
      REQUEST_LEAVE_TO_APPEAL,
      VERDICT,
      'short',
      'Áfrýjunarleyfi til Hæstaréttar',
    ],
    // A ruling is appealed or accepted, like a penalty decision.
    [ACCEPT, RULING, 'long', 'Una úrskurði'],
    [REQUEST_LEAVE_TO_APPEAL, RULING, 'long', 'Kæra til Hæstaréttar'],
  ] as const)(
    'spells %s of a %s out in the %s form',
    (decision, type, form, expected) => {
      expect(getAppealVerdictReviewDecisionLabel(decision, type, form)).toBe(
        expected,
      )
    },
  )
})

describe('getAppealVerdictReviewHeading', () => {
  it.each([
    [AppealRulingType.VERDICT, 'Ákvörðun um áfrýjun'],
    [AppealRulingType.RULING, 'Ákvörðun um kæru'],
  ])('heads the decisions on a %s with %s', (appealRulingType, expected) => {
    expect(getAppealVerdictReviewHeading(appealRulingType)).toBe(expected)
  })
})

describe('getAppealVerdictReviewCards', () => {
  const deadlineDate = new Date(2026, 5, 13)

  it('gives each defendant the lines of the office card, the service decision first', () => {
    const served: Defendant = {
      id: 'served',
      // What the office did about enforcement is not for this card.
      isSentToPrisonAdmin: true,
      sentToPrisonAdminDate: '2026-05-25T10:00:00.000Z',
      isClosedWithoutEnforcement: true,
      closedWithoutEnforcementDate: '2026-05-26T10:00:00.000Z',
      appealVerdicts: [
        {
          id: 'appeal_verdict_id',
          defendantId: 'served',
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceDecisionConfirmedDate: '2026-05-17T13:31:00.000Z',
          serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
          serviceDate: '2026-05-20T10:00:00.000Z',
          externalPoliceDocumentId: 'police_document_id',
          appealDecision: VerdictAppealDecision.POSTPONE,
        },
      ],
    }
    const untouched = defendant('untouched')

    expect(
      getAppealVerdictReviewCards([served, untouched], deadlineDate),
    ).toEqual([
      {
        defendant: served,
        items: [
          { text: 'Birta skal dómfellda dóminn' },
          { text: 'Áfrýjunarfrestur ákæruvalds: 13.06.2026' },
          { text: 'Dómur birtur 20.05.2026' },
          { text: 'Afstaða dómfellda: Tekur áfrýjunarfrest' },
        ],
      },
      {
        defendant: untouched,
        items: [{ text: 'Áfrýjunarfrestur ákæruvalds: 13.06.2026' }],
      },
    ])
  })

  // A service decision still in draft is not on the office's list, so there
  // is nothing to move.
  it('leaves the deadline first while the service decision is not confirmed', () => {
    const draft: Defendant = {
      id: 'draft',
      appealVerdicts: [
        {
          id: 'appeal_verdict_id',
          defendantId: 'draft',
          serviceRequirement: ServiceRequirement.NOT_APPLICABLE,
          appealDecision: VerdictAppealDecision.ACCEPT,
          externalPoliceDocumentId: 'police_document_id',
        },
      ],
    }

    expect(getAppealVerdictReviewCards([draft], deadlineDate)).toEqual([
      {
        defendant: draft,
        items: [
          { text: 'Áfrýjunarfrestur ákæruvalds: 13.06.2026' },
          { text: 'Afstaða dómfellda: Unir dómi' },
        ],
      },
    ])
  })

  // A defendant who did not appeal has no court of appeals verdict record,
  // and the enforcement of the district court verdict is not this card's.
  it('says nothing of enforcement for a defendant who did not appeal', () => {
    const enforced: Defendant = {
      id: 'enforced',
      isSentToPrisonAdmin: true,
      sentToPrisonAdminDate: '2026-04-01T10:00:00.000Z',
    }

    expect(getAppealVerdictReviewCards([enforced], deadlineDate)).toEqual([
      {
        defendant: enforced,
        items: [{ text: 'Áfrýjunarfrestur ákæruvalds: 13.06.2026' }],
      },
    ])
    expect(getAppealVerdictReviewCards([enforced], undefined)).toEqual([])
  })

  it('has no card for a defendant with nothing to say', () => {
    expect(getAppealVerdictReviewCards([defendant('a')], undefined)).toEqual([])
  })
})

describe('getAppealVerdictReviewDeadlineText', () => {
  const deadlineDate = new Date(2026, 5, 13)

  it('says when the deadline runs out', () => {
    expect(
      getAppealVerdictReviewDeadlineText({
        deadlineDate,
        isDeadlineExpired: false,
      }),
    ).toBe('Frestur til að áfrýja dómi rennur út 13.06.2026')
  })

  it('says when it ran out once it is past', () => {
    expect(
      getAppealVerdictReviewDeadlineText({
        deadlineDate,
        isDeadlineExpired: true,
      }),
    ).toBe('Frestur til að áfrýja dómi rann út 13.06.2026')
  })

  it('speaks of appealing a ruling when the court ruled', () => {
    expect(
      getAppealVerdictReviewDeadlineText(
        { deadlineDate, isDeadlineExpired: false },
        AppealRulingType.RULING,
      ),
    ).toBe('Frestur til að kæra úrskurð rennur út 13.06.2026')
  })

  it('says nothing without a deadline', () => {
    expect(getAppealVerdictReviewDeadlineText(undefined)).toBeUndefined()
  })
})

describe('getAppealVerdictTitle', () => {
  it.each([
    [AppealRulingType.VERDICT, 'Dómur'],
    [AppealRulingType.RULING, 'Úrskurður'],
    [undefined, 'Dómur'],
  ])('names a %s as %s', (appealRulingType, expected) => {
    expect(getAppealVerdictTitle(appealRulingType)).toBe(expected)
  })
})
