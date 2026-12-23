import {
  AppealCaseState,
  AppealEventType,
  CaseFileCategory,
  CaseState,
  CaseType,
  courtOfAppealsRoles,
  DefendantEventType,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { CivilClaimant, CourtSession, Defendant } from '../../repository'
import {
  canLimitedAccessUserViewCaseFile,
  canUserModifyCaseFileCategory,
  canUserViewCaseFileCategory,
  getConfirmedDefendantsForDefender,
  getDefenceUserCaseFileCategories,
  getDefenceUserVisiblePoliceCaseNumbers,
  getDefenderVisiblePoliceCaseNumbers,
  getSpokespersonVisiblePoliceCaseNumbers,
  isConfirmedDefenderOfSpecificDefendant,
  isRulingOrderInConfirmedCourtSession,
} from './caseFileCategory'

const makeDefendant = (
  overrides: Partial<{
    id: string
    defenderNationalId: string
    isDefenderChoiceConfirmed: boolean
    caseFilesSharedWithDefender: boolean
    appealDefenderNationalId: string
    isAppealDefenderConfirmed: boolean
    isAppealDefenderWaived: boolean
    policeCaseNumbers: string[]
    eventLogs: { eventType: DefendantEventType; created: Date }[]
  }> = {},
): Defendant =>
  ({
    id: overrides.id ?? 'defendant-id',
    defenderNationalId: overrides.defenderNationalId ?? null,
    isDefenderChoiceConfirmed: overrides.isDefenderChoiceConfirmed ?? false,
    caseFilesSharedWithDefender: overrides.caseFilesSharedWithDefender ?? false,
    appealDefenderNationalId: overrides.appealDefenderNationalId ?? null,
    isAppealDefenderConfirmed: overrides.isAppealDefenderConfirmed ?? false,
    isAppealDefenderWaived: overrides.isAppealDefenderWaived ?? false,
    policeCaseNumbers: overrides.policeCaseNumbers ?? [],
    eventLogs: overrides.eventLogs ?? [],
  } as unknown as Defendant)

const makeCivilClaimant = (
  overrides: Partial<{
    spokespersonNationalId: string
    isSpokespersonConfirmed: boolean
    caseFilesSharedWithSpokesperson: boolean
    policeCaseNumbers: string[]
    hasSpokesperson: boolean
    hasAppealSpokesperson: boolean
    appealSpokespersonNationalId: string
    isAppealSpokespersonConfirmed: boolean
  }> = {},
): CivilClaimant =>
  ({
    hasSpokesperson: overrides.hasSpokesperson ?? true,
    isSpokespersonConfirmed: overrides.isSpokespersonConfirmed ?? true,
    caseFilesSharedWithSpokesperson:
      overrides.caseFilesSharedWithSpokesperson ?? true,
    spokespersonNationalId: overrides.spokespersonNationalId ?? '1234567890',
    hasAppealSpokesperson: overrides.hasAppealSpokesperson,
    appealSpokespersonNationalId: overrides.appealSpokespersonNationalId,
    isAppealSpokespersonConfirmed: overrides.isAppealSpokespersonConfirmed,
    policeCaseNumbers: overrides.policeCaseNumbers ?? [],
  } as unknown as CivilClaimant)

describe('getDefenderVisiblePoliceCaseNumbers', () => {
  it('should return all police case numbers when no defendants have police case numbers (legacy case)', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: [],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: [],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    expect(result).toEqual(allNumbers)
  })

  it('should return all police case numbers when defendants array is empty', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      [],
      allNumbers,
    )

    expect(result).toEqual(allNumbers)
  })

  it('should return all police case numbers when defendants is undefined', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      undefined as unknown as Defendant[],
      allNumbers,
    )

    expect(result).toEqual(allNumbers)
  })

  it('should return only own defendant police case numbers plus unassigned', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1'],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-2'],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-1', '007-2026-3'])
  })

  it('should return union when defender represents multiple defendants', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1'],
      }),
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-2'],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-3'],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-1', '007-2026-2'])
  })

  it('should return only unassigned when defender is not found in defendants', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1', '007-2026-2'],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-3'])
  })

  it('should treat unconfirmed defender choice as not being a defender', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: false,
        policeCaseNumbers: ['007-2026-1'],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-2'],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    // Both numbers are assigned to defendants. The user's defendant has
    // unconfirmed defender choice, so the user is not recognized as a
    // defender of anyone. assignedToMe is empty, and there are no
    // unassigned numbers, so the result is empty.
    expect(result).toEqual([])
  })

  it('should handle shared LÖKE number between defendants', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1'],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1', '007-2026-2'],
      }),
    ]

    const result = getDefenderVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-1'])
  })
})

describe('getSpokespersonVisiblePoliceCaseNumbers', () => {
  it('should return all police case numbers when civil claimant has no police case numbers', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const civilClaimants = [
      makeCivilClaimant({
        spokespersonNationalId: '1234567890',
        policeCaseNumbers: [],
      }),
    ]

    const result = getSpokespersonVisiblePoliceCaseNumbers(
      '1234567890',
      civilClaimants,
      [],
      allNumbers,
    )

    expect(result).toEqual(allNumbers)
  })

  it('should return only civil claimant police case numbers plus unassigned', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const civilClaimants = [
      makeCivilClaimant({
        spokespersonNationalId: '1234567890',
        policeCaseNumbers: ['007-2026-1'],
      }),
    ]
    const defendants = [
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-2'],
      }),
    ]

    const result = getSpokespersonVisiblePoliceCaseNumbers(
      '1234567890',
      civilClaimants,
      defendants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-1', '007-2026-3'])
  })

  it('should return empty array when user is not a confirmed spokesperson', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']
    const civilClaimants = [
      makeCivilClaimant({
        spokespersonNationalId: '0987654321',
        policeCaseNumbers: ['007-2026-1'],
      }),
    ]

    const result = getSpokespersonVisiblePoliceCaseNumbers(
      '1234567890',
      civilClaimants,
      [],
      allNumbers,
    )

    expect(result).toEqual([])
  })

  it('should return empty array when case files are not shared with spokesperson', () => {
    const allNumbers = ['007-2026-1', '007-2026-2']
    const civilClaimants = [
      makeCivilClaimant({
        spokespersonNationalId: '1234567890',
        caseFilesSharedWithSpokesperson: false,
        policeCaseNumbers: ['007-2026-1'],
      }),
    ]

    const result = getSpokespersonVisiblePoliceCaseNumbers(
      '1234567890',
      civilClaimants,
      [],
      allNumbers,
    )

    expect(result).toEqual([])
  })
})

describe('getDefenceUserVisiblePoliceCaseNumbers', () => {
  it('should return union of defender and spokesperson visible numbers', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1'],
      }),
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-2'],
      }),
    ]
    const civilClaimants = [
      makeCivilClaimant({
        spokespersonNationalId: '1234567890',
        policeCaseNumbers: ['007-2026-2'],
      }),
    ]

    const result = getDefenceUserVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      civilClaimants,
      allNumbers,
    )

    expect(result).toEqual(['007-2026-1', '007-2026-2', '007-2026-3'])
  })

  it('should apply defender visibility rules when user is neither defender nor spokesperson', () => {
    const allNumbers = ['007-2026-1', '007-2026-2', '007-2026-3']
    const defendants = [
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
        policeCaseNumbers: ['007-2026-1', '007-2026-2'],
      }),
    ]

    const result = getDefenceUserVisiblePoliceCaseNumbers(
      '1234567890',
      defendants,
      [],
      allNumbers,
    )

    expect(result).toEqual(['007-2026-3'])
  })
})

describe('getConfirmedDefendantsForDefender', () => {
  it('should return only defendants where user is confirmed defender', () => {
    const confirmedDefendant = makeDefendant({
      id: 'defendant-1',
      defenderNationalId: '1234567890',
      isDefenderChoiceConfirmed: true,
    })
    const unconfirmedDefendant = makeDefendant({
      id: 'defendant-2',
      defenderNationalId: '1234567890',
      isDefenderChoiceConfirmed: false,
    })
    const otherDefenderDefendant = makeDefendant({
      id: 'defendant-3',
      defenderNationalId: '0987654321',
      isDefenderChoiceConfirmed: true,
    })

    const result = getConfirmedDefendantsForDefender('1234567890', [
      confirmedDefendant,
      unconfirmedDefendant,
      otherDefenderDefendant,
    ])

    expect(result).toEqual([confirmedDefendant])
  })

  it('should return multiple defendants when defender represents multiple defendants', () => {
    const defendant1 = makeDefendant({
      id: 'defendant-1',
      defenderNationalId: '1234567890',
      isDefenderChoiceConfirmed: true,
    })
    const defendant2 = makeDefendant({
      id: 'defendant-2',
      defenderNationalId: '1234567890',
      isDefenderChoiceConfirmed: true,
    })

    const result = getConfirmedDefendantsForDefender('1234567890', [
      defendant1,
      defendant2,
    ])

    expect(result).toEqual([defendant1, defendant2])
  })

  it('should return empty array when defendants is undefined', () => {
    const result = getConfirmedDefendantsForDefender('1234567890', undefined)

    expect(result).toEqual([])
  })

  it('should return empty array when no defendants match', () => {
    const defendants = [
      makeDefendant({
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
      }),
    ]

    const result = getConfirmedDefendantsForDefender('1234567890', defendants)

    expect(result).toEqual([])
  })
})

describe('isRulingOrderInConfirmedCourtSession', () => {
  const fileId = 'ruling-order-file-id'

  const makeSession = (
    overrides: Partial<{ isConfirmed: boolean; rulingFileId: string | null }>,
  ): CourtSession =>
    ({
      isConfirmed: overrides.isConfirmed ?? false,
      rulingFileId: 'rulingFileId' in overrides ? overrides.rulingFileId : null,
    } as unknown as CourtSession)

  it('should return true when a confirmed session references the file', () => {
    const courtSessions = [
      makeSession({ isConfirmed: false, rulingFileId: 'other' }),
      makeSession({ isConfirmed: true, rulingFileId: fileId }),
    ]

    expect(isRulingOrderInConfirmedCourtSession(fileId, courtSessions)).toBe(
      true,
    )
  })

  it('should return false when the referencing session is not confirmed', () => {
    const courtSessions = [
      makeSession({ isConfirmed: false, rulingFileId: fileId }),
    ]

    expect(isRulingOrderInConfirmedCourtSession(fileId, courtSessions)).toBe(
      false,
    )
  })

  it('should return false when no session references the file', () => {
    const courtSessions = [
      makeSession({ isConfirmed: true, rulingFileId: 'other' }),
    ]

    expect(isRulingOrderInConfirmedCourtSession(fileId, courtSessions)).toBe(
      false,
    )
  })

  it('should return false when there are no court sessions', () => {
    expect(isRulingOrderInConfirmedCourtSession(fileId, undefined)).toBe(false)
  })
})

describe('canLimitedAccessUserViewCaseFile - ruling order', () => {
  const defenceUser = {
    role: UserRole.DEFENDER,
    nationalId: '1234567890',
    name: 'Verjandi',
  } as User

  const viewRulingOrder = (isRulingOrderInConfirmedCourtSession: boolean) =>
    canLimitedAccessUserViewCaseFile({
      user: defenceUser,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.RECEIVED,
      caseFileCategory: CaseFileCategory.COURT_INDICTMENT_RULING_ORDER,
      isRulingOrderInConfirmedCourtSession,
    })

  it('should hide a ruling order that is not in a confirmed court session', () => {
    expect(viewRulingOrder(false)).toBe(false)
  })

  it('should show a ruling order that is in a confirmed court session', () => {
    expect(viewRulingOrder(true)).toBe(true)
  })
})

describe('getDefenceUserCaseFileCategories - appeal confirmation', () => {
  const nationalId = '1234567890'

  it('returns the full district set for a confirmed appeal defender', () => {
    const categories = getDefenceUserCaseFileCategories(
      nationalId,
      CaseType.INDICTMENT,
      [
        makeDefendant({
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
    )

    expect(categories).toContain(CaseFileCategory.CASE_FILE)
    expect(categories).toContain(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    )
  })

  it('returns the full district set for a confirmed appeal spokesperson', () => {
    const categories = getDefenceUserCaseFileCategories(
      nationalId,
      CaseType.INDICTMENT,
      undefined,
      [
        makeCivilClaimant({
          hasAppealSpokesperson: true,
          appealSpokespersonNationalId: nationalId,
          isAppealSpokespersonConfirmed: true,
        }),
      ],
    )

    expect(categories).toContain(CaseFileCategory.CASE_FILE)
  })

  it('keeps the full district set for a confirmed district defender without appeal confirmation', () => {
    const categories = getDefenceUserCaseFileCategories(
      nationalId,
      CaseType.INDICTMENT,
      [
        makeDefendant({
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
        }),
      ],
    )

    expect(categories).toContain(CaseFileCategory.CASE_FILE)
    expect(categories).toContain(
      CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    )
  })
})

describe('verdict appeal ruling', () => {
  const nationalId = '1234567890'
  const category = CaseFileCategory.VERDICT_APPEAL_RULING
  const otherUsers: [UserRole, InstitutionType | undefined][] = [
    [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
    [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
    [
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    ],
    [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON_ADMIN],
    [UserRole.DEFENDER, undefined],
  ]
  const toUser = (role: UserRole, type?: InstitutionType) =>
    ({ role, institution: type ? { type } : undefined } as User)

  describe('modify', () => {
    it.each(courtOfAppealsRoles)('is allowed for %s', (role) => {
      expect(
        canUserModifyCaseFileCategory(
          toUser(role, InstitutionType.COURT_OF_APPEALS),
          category,
        ),
      ).toBe(true)
    })

    it.each([
      ...otherUsers,
      [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT],
    ])('is not allowed for %s at %s', (role, type) => {
      expect(canUserModifyCaseFileCategory(toUser(role, type), category)).toBe(
        false,
      )
    })

    it('is not allowed without a user', () => {
      expect(canUserModifyCaseFileCategory(undefined, category)).toBe(false)
    })

    it('leaves every other category alone', () => {
      const others = Object.values(CaseFileCategory).filter(
        (other) =>
          other !== category &&
          other !== CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
      )

      expect(
        others.every((other) =>
          canUserModifyCaseFileCategory(undefined, other),
        ),
      ).toBe(true)
      expect(canUserModifyCaseFileCategory(undefined, undefined)).toBe(true)
    })
  })

  describe('view', () => {
    const notCompletedStates = Object.values(AppealCaseState).filter(
      (state) => state !== AppealCaseState.COMPLETED,
    )

    it.each(courtOfAppealsRoles)('is allowed for %s in every state', (role) => {
      const user = toUser(role, InstitutionType.COURT_OF_APPEALS)

      expect(
        [...Object.values(AppealCaseState), undefined].every((state) =>
          canUserViewCaseFileCategory(user, category, state),
        ),
      ).toBe(true)
    })

    it.each(otherUsers)(
      'is allowed for %s at %s once the appeal is completed',
      (role, type) => {
        expect(
          canUserViewCaseFileCategory(
            toUser(role, type),
            category,
            AppealCaseState.COMPLETED,
          ),
        ).toBe(true)
      },
    )

    it.each([
      UserRole.DISTRICT_COURT_JUDGE,
      UserRole.DISTRICT_COURT_REGISTRAR,
      UserRole.DISTRICT_COURT_ASSISTANT,
    ])('is not allowed for %s even once the appeal is completed', (role) => {
      expect(
        canUserViewCaseFileCategory(
          toUser(role, InstitutionType.DISTRICT_COURT),
          category,
          AppealCaseState.COMPLETED,
        ),
      ).toBe(false)
    })

    it.each(otherUsers)(
      'is not allowed for %s at %s before the appeal is completed',
      (role, type) => {
        const user = toUser(role, type)

        expect(
          [...notCompletedStates, undefined].some((state) =>
            canUserViewCaseFileCategory(user, category, state),
          ),
        ).toBe(false)
      },
    )
  })

  it('is not among the district defence categories', () => {
    expect(
      getDefenceUserCaseFileCategories(nationalId, CaseType.INDICTMENT, [
        makeDefendant({
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
        }),
      ]),
    ).not.toContain(category)
  })

  const viewAsLimitedAccessUser = (
    role: UserRole,
    type: InstitutionType | undefined,
    verdictAppealState?: AppealCaseState,
    {
      defendants = [
        makeDefendant({
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
      civilClaimants,
    }: { defendants?: Defendant[]; civilClaimants?: CivilClaimant[] } = {},
  ) =>
    canLimitedAccessUserViewCaseFile({
      user: {
        nationalId,
        name: 'Limited Access User',
        role,
        institution: type ? { type } : undefined,
      } as User,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: category,
      defendants,
      civilClaimants,
      verdictAppealState,
    })

  it.each([
    [UserRole.DEFENDER, undefined],
    [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON_ADMIN],
  ])(
    'can be viewed by limited access user %s at %s once the appeal is completed',
    (role, type) => {
      expect(
        viewAsLimitedAccessUser(role, type, AppealCaseState.COMPLETED),
      ).toBe(true)
    },
  )

  it.each([
    [UserRole.DEFENDER, undefined],
    [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON_ADMIN],
  ])(
    'cannot be viewed by limited access user %s at %s before the appeal is completed',
    (role, type) => {
      expect(
        viewAsLimitedAccessUser(role, type, AppealCaseState.READY_TO_COMPLETE),
      ).toBe(false)
      expect(viewAsLimitedAccessUser(role, type, undefined)).toBe(false)
    },
  )

  it('can be viewed by a confirmed appeal spokesperson', () => {
    expect(
      viewAsLimitedAccessUser(
        UserRole.DEFENDER,
        undefined,
        AppealCaseState.COMPLETED,
        {
          defendants: [],
          civilClaimants: [
            makeCivilClaimant({
              spokespersonNationalId: '0000000000',
              appealSpokespersonNationalId: nationalId,
              isAppealSpokespersonConfirmed: true,
            }),
          ],
        },
      ),
    ).toBe(true)
  })

  it('cannot be viewed by a district defender who is not on the appeal', () => {
    expect(
      viewAsLimitedAccessUser(
        UserRole.DEFENDER,
        undefined,
        AppealCaseState.COMPLETED,
        {
          defendants: [
            makeDefendant({
              defenderNationalId: nationalId,
              isDefenderChoiceConfirmed: true,
              caseFilesSharedWithDefender: true,
            }),
          ],
        },
      ),
    ).toBe(false)
  })

  it('cannot be viewed by a district spokesperson who is not on the appeal', () => {
    expect(
      viewAsLimitedAccessUser(
        UserRole.DEFENDER,
        undefined,
        AppealCaseState.COMPLETED,
        {
          defendants: [],
          civilClaimants: [
            makeCivilClaimant({
              spokespersonNationalId: nationalId,
              isSpokespersonConfirmed: true,
              caseFilesSharedWithSpokesperson: true,
              hasSpokesperson: true,
            }),
          ],
        },
      ),
    ).toBe(false)
  })

  it('cannot be viewed by an appeal defender whose appointment was waived', () => {
    expect(
      viewAsLimitedAccessUser(
        UserRole.DEFENDER,
        undefined,
        AppealCaseState.COMPLETED,
        {
          defendants: [
            makeDefendant({
              appealDefenderNationalId: nationalId,
              isAppealDefenderConfirmed: true,
              isAppealDefenderWaived: true,
            }),
          ],
        },
      ),
    ).toBe(false)
  })

  it('cannot be viewed by prison staff', () => {
    expect(
      viewAsLimitedAccessUser(
        UserRole.PRISON_SYSTEM_STAFF,
        InstitutionType.PRISON,
        AppealCaseState.COMPLETED,
      ),
    ).toBe(false)
  })
})

describe('district court verdict appeal case file', () => {
  const category = CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE
  const toUser = (role: UserRole, type?: InstitutionType) =>
    ({ role, institution: type ? { type } : undefined } as User)
  const appealStates = [...Object.values(AppealCaseState), undefined]

  it.each([
    [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT, true],
    [UserRole.DISTRICT_COURT_REGISTRAR, InstitutionType.DISTRICT_COURT, true],
    [UserRole.DISTRICT_COURT_ASSISTANT, InstitutionType.DISTRICT_COURT, true],
    [
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      true,
    ],
    [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE, false],
    [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE, false],
    [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS, false],
    [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON_ADMIN, false],
    [UserRole.DEFENDER, undefined, false],
  ])(
    'is viewed by %s at %s in every appeal state: %s',
    (role, type, expected) => {
      const user = toUser(role, type)

      expect(
        appealStates.map((state) =>
          canUserViewCaseFileCategory(user, category, state),
        ),
      ).toEqual(appealStates.map(() => expected))
    },
  )

  it.each([
    [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT, true],
    [UserRole.DISTRICT_COURT_ASSISTANT, InstitutionType.DISTRICT_COURT, true],
    [
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      false,
    ],
    [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE, false],
    [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS, false],
  ])('is created or deleted by %s at %s: %s', (role, type, expected) => {
    expect(canUserModifyCaseFileCategory(toUser(role, type), category)).toBe(
      expected,
    )
  })
})

describe('canLimitedAccessUserViewCaseFile - appeal confirmation', () => {
  const nationalId = '1234567890'
  const user = {
    nationalId,
    name: 'Appeal Defender',
    role: UserRole.DEFENDER,
  } as User

  it('allows district case files for a confirmed appeal defender', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.CASE_FILE,
      defendants: [
        makeDefendant({
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
    })

    expect(canView).toBe(true)
  })

  it('denies access when the appeal defender appointment is waived', () => {
    const categories = getDefenceUserCaseFileCategories(
      nationalId,
      CaseType.INDICTMENT,
      [
        makeDefendant({
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
          isAppealDefenderWaived: true,
        }),
      ],
    )

    expect(categories).not.toContain(CaseFileCategory.CASE_FILE)
  })

  it('denies access when the appeal spokesperson has been removed', () => {
    const categories = getDefenceUserCaseFileCategories(
      nationalId,
      CaseType.INDICTMENT,
      undefined,
      [
        makeCivilClaimant({
          hasAppealSpokesperson: false,
          appealSpokespersonNationalId: nationalId,
          isAppealSpokespersonConfirmed: true,
          hasSpokesperson: false,
          isSpokespersonConfirmed: false,
          caseFilesSharedWithSpokesperson: false,
          spokespersonNationalId: '0000000000',
        }),
      ],
    )

    expect(categories).not.toContain(CaseFileCategory.CASE_FILE)
  })

  it('allows criminal records for the defendant the appeal defender is confirmed for', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.CRIMINAL_RECORD,
      defendantId: 'defendant-id',
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
    })

    expect(canView).toBe(true)
  })

  it('denies criminal records for a defendant the appeal defender is not confirmed for', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.CRIMINAL_RECORD,
      defendantId: 'other-defendant-id',
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
        makeDefendant({
          id: 'other-defendant-id',
          appealDefenderNationalId: '9999999999',
          isAppealDefenderConfirmed: true,
        }),
      ],
    })

    expect(canView).toBe(false)
  })
})

describe('isConfirmedDefenderOfSpecificDefendant', () => {
  it('should return true when user is confirmed defender of the specific defendant', () => {
    const defendants = [
      makeDefendant({
        id: 'defendant-1',
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
      }),
      makeDefendant({
        id: 'defendant-2',
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
      }),
    ]

    const result = isConfirmedDefenderOfSpecificDefendant(
      '1234567890',
      'defendant-1',
      defendants,
    )

    expect(result).toBe(true)
  })

  it('should return false when user is not confirmed defender of the specific defendant', () => {
    const defendants = [
      makeDefendant({
        id: 'defendant-1',
        defenderNationalId: '1234567890',
        isDefenderChoiceConfirmed: true,
      }),
      makeDefendant({
        id: 'defendant-2',
        defenderNationalId: '0987654321',
        isDefenderChoiceConfirmed: true,
      }),
    ]

    const result = isConfirmedDefenderOfSpecificDefendant(
      '1234567890',
      'defendant-2',
      defendants,
    )

    expect(result).toBe(false)
  })
})

describe('canLimitedAccessUserViewCaseFile - verdict appeal cutoff exemption', () => {
  const nationalId = '1234567890'
  const user = {
    nationalId,
    name: 'Defender',
    role: UserRole.DEFENDER,
  } as User
  const cutoff = new Date('2024-01-10')
  const afterCutoff = new Date('2024-02-01')

  it('denies a post-cutoff co-defendant statement to a district-only dismissed defender', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'co-defendant',
      fileCreated: afterCutoff,
      defendants: [
        makeDefendant({
          id: 'own-defendant',
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
          eventLogs: [
            {
              eventType: DefendantEventType.INDICTMENT_DISMISSED,
              created: cutoff,
            },
          ],
        }),
        makeDefendant({
          id: 'co-defendant',
          defenderNationalId: '9999999999',
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
        }),
      ],
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'co-defendant',
          created: afterCutoff,
        },
      ],
    })

    expect(canView).toBe(false)
  })

  it('allows a post-cutoff co-defendant statement to a confirmed appeal advocate', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'co-defendant',
      fileCreated: afterCutoff,
      defendants: [
        makeDefendant({
          id: 'own-defendant',
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
          eventLogs: [
            {
              eventType: DefendantEventType.INDICTMENT_DISMISSED,
              created: cutoff,
            },
          ],
        }),
        makeDefendant({
          id: 'co-defendant',
          defenderNationalId: '9999999999',
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
        }),
      ],
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'co-defendant',
          created: afterCutoff,
        },
      ],
    })

    expect(canView).toBe(true)
  })
})

describe('canLimitedAccessUserViewCaseFile - incomplete verdict statements', () => {
  const nationalId = '1234567890'
  const user = {
    nationalId,
    name: 'Appeal Defender',
    role: UserRole.DEFENDER,
  } as User
  const filedAt = new Date('2024-02-01T12:00:00Z')
  const beforeFiling = new Date('2024-02-01T11:00:00Z')
  const afterFiling = new Date('2024-02-01T13:00:00Z')

  it('allows the confirmed appeal advocate to see their own incomplete statement', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'defendant-id',
      fileCreated: beforeFiling,
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
      appealEventLogs: [],
    })

    expect(canView).toBe(true)
  })

  it('hides a co-defendant incomplete statement until APPEAL_STATEMENT_SENT', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'co-defendant',
      fileCreated: beforeFiling,
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
        makeDefendant({
          id: 'co-defendant',
          appealDefenderNationalId: '9999999999',
          isAppealDefenderConfirmed: true,
        }),
      ],
      appealEventLogs: [],
    })

    expect(canView).toBe(false)
  })

  it('shows a co-defendant statement filed on or before APPEAL_STATEMENT_SENT', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'co-defendant',
      fileCreated: beforeFiling,
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
        makeDefendant({
          id: 'co-defendant',
          appealDefenderNationalId: '9999999999',
          isAppealDefenderConfirmed: true,
        }),
      ],
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'co-defendant',
          created: filedAt,
        },
      ],
    })

    expect(canView).toBe(true)
  })

  it('hides a co-defendant orphan upload created after APPEAL_STATEMENT_SENT', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'co-defendant',
      fileCreated: afterFiling,
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
        makeDefendant({
          id: 'co-defendant',
          appealDefenderNationalId: '9999999999',
          isAppealDefenderConfirmed: true,
        }),
      ],
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'co-defendant',
          created: filedAt,
        },
      ],
    })

    expect(canView).toBe(false)
  })

  // Even the statement of the defendant they defended, once filed: it was
  // written for the court of appeals by whoever defends them there.
  it('hides a filed statement from a defender who only had the case in the district court', () => {
    const canView = canLimitedAccessUserViewCaseFile({
      user,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      defendantId: 'defendant-id',
      fileCreated: beforeFiling,
      defendants: [
        makeDefendant({
          id: 'defendant-id',
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
          appealDefenderNationalId: '9999999999',
          isAppealDefenderConfirmed: true,
        }),
      ],
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'defendant-id',
          created: filedAt,
        },
      ],
    })

    expect(canView).toBe(false)
  })
})

describe('canLimitedAccessUserViewCaseFile - prosecution verdict appeal case file', () => {
  const nationalId = '1234567890'
  const category = CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE
  const defender = {
    nationalId,
    name: 'Defender',
    role: UserRole.DEFENDER,
  } as User
  const dismissed = new Date('2024-01-10')
  const uploaded = new Date('2024-02-01')

  const canDefenderView = (
    defendants?: Defendant[],
    civilClaimants?: CivilClaimant[],
  ) =>
    canLimitedAccessUserViewCaseFile({
      user: defender,
      caseType: CaseType.INDICTMENT,
      caseState: CaseState.COMPLETED,
      caseFileCategory: category,
      fileCreated: uploaded,
      defendants,
      civilClaimants,
      appealEventLogs: [],
    })

  it.each([
    [
      'a confirmed appeal defender',
      [
        makeDefendant({
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
        }),
      ],
      undefined,
    ],
    [
      'a confirmed appeal spokesperson',
      undefined,
      [
        makeCivilClaimant({
          hasSpokesperson: false,
          isSpokespersonConfirmed: false,
          caseFilesSharedWithSpokesperson: false,
          spokespersonNationalId: '0000000000',
          appealSpokespersonNationalId: nationalId,
          isAppealSpokespersonConfirmed: true,
        }),
      ],
    ],
  ])('can be viewed by %s', (_, defendants, civilClaimants) => {
    expect(canDefenderView(defendants, civilClaimants)).toBe(true)
  })

  // The file is sent in for the appeal, so an advocate who only had the case
  // in the district court does not get it, whatever access they had there.
  it('cannot be viewed by a district defender with access to the case files', () => {
    expect(
      canDefenderView([
        makeDefendant({
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
        }),
      ]),
    ).toBe(false)
  })

  it('can be viewed by a confirmed appeal advocate whose client was dismissed before it was filed', () => {
    expect(
      canDefenderView([
        makeDefendant({
          defenderNationalId: nationalId,
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
          appealDefenderNationalId: nationalId,
          isAppealDefenderConfirmed: true,
          eventLogs: [
            {
              eventType: DefendantEventType.INDICTMENT_DISMISSED,
              created: dismissed,
            },
          ],
        }),
      ]),
    ).toBe(true)
  })
})
