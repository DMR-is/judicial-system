import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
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
  getChangedAppealVerdictReviewDecisions,
  getDefendantsRequiringAppealVerdictReview,
  isAppealVerdictReader,
  isAppealVerdictReviewer,
  isAppealVerdictReviewMissing,
  isVerdictAppealFollower,
  wasAppealVerdictReviewed,
} from './AppealVerdictReview.logic'

const { ACCEPT, REQUEST_LEAVE_TO_APPEAL } = AppealVerdictReviewDecision

const defendant = (
  id: string,
  appealVerdictReviewDecision?: AppealVerdictReviewDecision | null,
): Defendant => ({ id, appealVerdictReviewDecision })

describe('isVerdictAppealFollower', () => {
  const publicProsecutionUser = {
    role: UserRole.PROSECUTOR,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  it.each(
    Object.values(AppealCaseState).filter(
      (state) => state !== AppealCaseState.WITHDRAWN,
    ),
  )('is any prosecutor at the office while the appeal is %s', (appealState) => {
    expect(
      isVerdictAppealFollower(
        { verdictAppealCase: { id: 'appeal', appealState } },
        publicProsecutionUser,
      ),
    ).toBe(true)
  })

  it('is nobody once the appeal is withdrawn, or without one', () => {
    expect(
      isVerdictAppealFollower(
        {
          verdictAppealCase: {
            id: 'appeal',
            appealState: AppealCaseState.WITHDRAWN,
          },
        },
        publicProsecutionUser,
      ),
    ).toBe(false)
    expect(
      isVerdictAppealFollower(
        { verdictAppealCase: null },
        publicProsecutionUser,
      ),
    ).toBe(false)
  })

  it.each([
    [
      'a prosecutor at another office',
      {
        role: UserRole.PROSECUTOR,
        institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
      },
    ],
    [
      'the office staff',
      {
        role: UserRole.PUBLIC_PROSECUTOR_STAFF,
        institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
      },
    ],
  ])('is not %s', (_, user) => {
    expect(
      isVerdictAppealFollower(
        {
          verdictAppealCase: {
            id: 'appeal',
            appealState: AppealCaseState.RECEIVED,
          },
        },
        user as User,
      ),
    ).toBe(false)
  })
})

describe('isAppealVerdictReader', () => {
  const publicProsecutionUser = {
    role: UserRole.PROSECUTOR,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User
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

  it.each([
    [
      'a prosecutor at another office',
      {
        role: UserRole.PROSECUTOR,
        institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
      },
    ],
    [
      'the office staff',
      {
        role: UserRole.PUBLIC_PROSECUTOR_STAFF,
        institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
      },
    ],
    ['no user', undefined],
  ])('is not %s', (_, user) => {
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

describe('getDefendantsRequiringAppealVerdictReview', () => {
  it('leaves out defendants whose indictment was cancelled or dismissed', () => {
    const convicted = defendant('convicted')

    expect(
      getDefendantsRequiringAppealVerdictReview([
        convicted,
        {
          ...defendant('dismissed'),
          indictmentCancelledOrDismissedState: {
            type: CaseIndictmentRulingDecision.DISMISSAL,
            time: '2020-09-16T19:50:08.033Z',
          },
        },
      ]),
    ).toEqual([convicted])
  })

  it.each([undefined, null])('has none for %s', (defendants) => {
    expect(getDefendantsRequiringAppealVerdictReview(defendants)).toEqual([])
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
  it('spells the decision out', () => {
    expect(getAppealVerdictReviewDecisionLabel(ACCEPT)).toBe(
      'Una Landsréttardómi',
    )
    expect(getAppealVerdictReviewDecisionLabel(REQUEST_LEAVE_TO_APPEAL)).toBe(
      'Áfrýjunarleyfi til Hæstaréttar',
    )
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

  it('says nothing without a deadline', () => {
    expect(getAppealVerdictReviewDeadlineText(undefined)).toBeUndefined()
  })
})
