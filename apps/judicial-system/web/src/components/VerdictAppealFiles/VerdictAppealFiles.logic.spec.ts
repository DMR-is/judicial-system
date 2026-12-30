import type { Lawyer } from '@judicial/judicial-system/types'
import { AppealEventType, Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  CaseFile,
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealCaseType,
  CaseFileCategory,
  CaseType,
  InstitutionType,
  UserRole,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockUser } from '@judicial/judicial-system-web/src/utils/mocks'

import {
  canConfirmAppealSummonsRow,
  canDefenceUserAccessVerdictAppealFiles,
  canShowAddVerdictAppealFiles,
  canShowIssueAppealSummons,
  canViewVerdictAppealFile,
  canViewVerdictAppealStatementFile,
  formatAppealProcessDateTime,
  formatAppealSummonsFileName,
  formatAppealSummonsSentToCourtOfAppealsTooltip,
  getAppealAppointmentLetters,
  getAppealSummonsConfirmedBy,
  getAppealSummonsMenuItems,
  getAppealSummonsRows,
  getAppealSummonsServiceBanners,
  getAppealSummonsServiceCertificateRows,
  getAppealSummonsServiceRecipientOptions,
  getDistrictCourtVerdictAppealCaseFiles,
  getProsecutionVerdictAppealCaseFiles,
  getVerdictAppealFileGroupKey,
  getVerdictAppealFileGroups,
  getVerdictAppealFileGroupTitle,
  getVerdictAppealFileSentInBy,
  hasStandingVerdictAppeal,
  isVerdictAppealFollower,
  showsAppealSummonses,
} from './VerdictAppealFiles.logic'

const publicProsecutorUser = (): User => {
  const user = mockUser(UserRole.PROSECUTOR)

  return {
    ...user,
    institution: {
      ...(user.institution ?? {
        id: '',
        created: '',
        modified: '',
        name: '',
        active: true,
        type: InstitutionType.DISTRICT_PROSECUTORS_OFFICE,
      }),
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  }
}

describe('formatAppealSummonsFileName', () => {
  it('appends the created date to the file name', () => {
    expect(
      formatAppealSummonsFileName({ created: '2026-10-07T12:00:00.000Z' }),
    ).toBe('Áfrýjunarstefna 07.10.2026.pdf')
  })

  it('falls back when created is missing', () => {
    expect(formatAppealSummonsFileName({})).toBe('Áfrýjunarstefna.pdf')
  })
})

describe('getVerdictAppealFileGroups', () => {
  const defenderNationalId = '1111111111'
  const user = {
    id: 'user_id',
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
  } as User

  const file = (
    id: string,
    defendantId: string,
    category: CaseFileCategory,
    created: string,
  ): CaseFile => ({ id, defendantId, category, created, name: `${id}.pdf` })

  const theCase = (caseFiles: CaseFile[]): WorkingCase =>
    ({
      id: 'case_id',
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: 'own_client_id',
          name: 'Eigin sakborningur',
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender: true,
          defenderNationalId,
        },
        {
          id: 'other_client_id',
          name: 'Annar sakborningur',
          isDefenderChoiceConfirmed: true,
          defenderNationalId: '2222222222',
        },
      ],
      caseFiles,
    } as WorkingCase)

  it('should return nothing when no declaration has been filed', () => {
    expect(
      getVerdictAppealFileGroups(
        theCase([
          file(
            'a',
            'own_client_id',
            CaseFileCategory.DEFENDANT_CASE_FILE,
            '2026-06-04T13:34:00.000Z',
          ),
        ]),
        user,
      ),
    ).toEqual([])
  })

  it('should include files for an appeal-confirmed defendant without district confirmation', () => {
    const appealOnlyCase = {
      id: 'case_id',
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: 'appeal_client_id',
          name: 'Áfrýjunarverjandi',
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
      caseFiles: [
        file(
          'declaration',
          'appeal_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
      ],
    } as WorkingCase

    expect(getVerdictAppealFileGroups(appealOnlyCase, user)).toEqual([
      {
        defendant: appealOnlyCase.defendants?.[0],
        files: appealOnlyCase.caseFiles,
      },
    ])
  })

  it('should group the declaration and its files under the defendant, oldest first', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'attachment',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
          '2026-06-04T13:35:00.000Z',
        ),
        file(
          'declaration',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
      ]),
      user,
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].defendant?.id).toBe('own_client_id')
    expect(groups[0].files.map((f) => f.id)).toEqual([
      'declaration',
      'attachment',
    ])
  })

  it('should leave out the files of a defendant this defender does not represent', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'own',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
        file(
          'other',
          'other_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-05T13:34:00.000Z',
        ),
      ]),
      user,
    )

    expect(groups.map((g) => g.defendant?.id)).toEqual(['own_client_id'])
  })

  it('should show a prosecution user every defendant, in case order', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'other',
          'other_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-03T13:34:00.000Z',
        ),
        file(
          'own',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
      ]),
      mockUser(UserRole.PROSECUTOR),
    )

    expect(groups.map((g) => g.defendant?.id)).toEqual([
      'own_client_id',
      'other_client_id',
    ])
  })

  // The declaration is one of the documents an appeal arrives at the court of
  // appeals with, so the court sees every defendant's - it is neither a
  // prosecution nor a defence user, so without naming it the shared rule
  // leaves it with nothing.
  it('should show the court of appeals every defendant', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'other',
          'other_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-03T13:34:00.000Z',
        ),
        file(
          'own',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
      ]),
      mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
    )

    expect(groups.map((g) => g.defendant?.id)).toEqual([
      'own_client_id',
      'other_client_id',
    ])
  })

  // The public prosecution office acts on every appeal, and registers the ones
  // that arrive by letter, so it sees every defendant's declaration too.
  it('should show the public prosecution office every defendant', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'other',
          'other_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-03T13:34:00.000Z',
        ),
        file(
          'own',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
      ]),
      mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
    )

    expect(groups.map((g) => g.defendant?.id)).toEqual([
      'own_client_id',
      'other_client_id',
    ])
  })

  const withFiledStatement = (
    caseFiles: CaseFile[],
    party: { defendantId?: string; civilClaimantId?: string } = {
      defendantId: 'own_client_id',
    },
    filedAt = '2026-06-05T14:00:00.000Z',
  ): WorkingCase =>
    ({
      ...theCase(caseFiles),
      verdictAppealCase: {
        id: 'appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        appealEventLogs: [
          {
            id: 'sent',
            eventType: AppealEventType.APPEAL_STATEMENT_SENT,
            defendantId: party.defendantId,
            civilClaimantId: party.civilClaimantId,
            created: filedAt,
          },
        ],
      },
    } as WorkingCase)

  // The district court is asked for the appeal's files, not shown the parties'.
  it('should show the district court no declaration or greinargerð', () => {
    expect(
      getVerdictAppealFileGroups(
        withFiledStatement([
          file(
            'declaration',
            'own_client_id',
            CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
            '2026-06-04T13:34:00.000Z',
          ),
          file(
            'statement',
            'own_client_id',
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            '2026-06-05T13:34:00.000Z',
          ),
        ]),
        mockUser(UserRole.DISTRICT_COURT_JUDGE),
      ),
    ).toEqual([])
  })

  // Greinargerð mirrors kærumál: CoA / prosecution / defence see every party's
  // statement on the overview, not only the client's the defender represents.
  it('should include a filed greinargerð under the defendant for CoA', () => {
    const groups = getVerdictAppealFileGroups(
      withFiledStatement([
        file(
          'declaration',
          'own_client_id',
          CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          '2026-06-04T13:34:00.000Z',
        ),
        file(
          'statement',
          'own_client_id',
          CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          '2026-06-05T13:34:00.000Z',
        ),
      ]),
      mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].files.map((f) => f.id)).toEqual([
      'declaration',
      'statement',
    ])
  })

  it('should hide a statement upload until APPEAL_STATEMENT_SENT exists', () => {
    const groups = getVerdictAppealFileGroups(
      theCase([
        file(
          'statement',
          'own_client_id',
          CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          '2026-06-05T13:34:00.000Z',
        ),
      ]),
      mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
    )

    expect(groups).toEqual([])
  })

  it('should show another defendants greinargerð to a defence user', () => {
    const groups = getVerdictAppealFileGroups(
      withFiledStatement(
        [
          file(
            'other-statement',
            'other_client_id',
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            '2026-06-05T13:34:00.000Z',
          ),
        ],
        { defendantId: 'other_client_id' },
      ),
      user,
    )

    expect(groups.map((g) => g.defendant?.id)).toEqual(['other_client_id'])
    expect(groups[0].files.map((f) => f.id)).toEqual(['other-statement'])
  })

  it('should keep a co-defendant greinargerð when that defendant is absent from the list', () => {
    const appealOnlyCase = {
      ...withFiledStatement(
        [
          file(
            'other-statement',
            'other_client_id',
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            '2026-06-05T13:34:00.000Z',
          ),
        ],
        { defendantId: 'other_client_id' },
      ),
      defendants: [
        {
          id: 'own_client_id',
          name: 'Eigin sakborningur',
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
    } as WorkingCase

    const groups = getVerdictAppealFileGroups(appealOnlyCase, user)

    expect(groups.map((g) => g.defendant?.id)).toEqual(['other_client_id'])
    expect(getVerdictAppealFileGroupKey(groups[0])).toBe('other_client_id')
    expect(getVerdictAppealFileGroupTitle(groups[0])).toBe('Dómfelldi')
    expect(getVerdictAppealFileSentInBy(groups[0], groups[0].files[0])).toBe(
      'Verjandi sendi inn',
    )
  })

  it('should not reconstruct filer initials from the current advocate on a redacted statement', () => {
    expect(
      getVerdictAppealFileSentInBy(
        {
          defendant: {
            id: 'other_client_id',
            name: 'Annar sakborningur',
            appealDefenderName: 'Verjandi Vilhjálmsdóttir',
          },
          files: [],
        },
        {
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
        },
      ),
    ).toBe('Verjandi sendi inn')
  })

  it('should fall back to the current advocate only for declarations without stored attribution', () => {
    expect(
      getVerdictAppealFileSentInBy(
        {
          defendant: {
            id: 'own_client_id',
            name: 'Eigin sakborningur',
            appealDefenderName: 'Verjandi Vilhjálmsdóttir',
          },
          files: [],
        },
        {
          category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
        },
      ),
    ).toBe('Verjandi (VV) sendi inn')
  })

  it('should not reconstruct filer initials from the current spokesperson on a redacted civil-claimant statement', () => {
    expect(
      getVerdictAppealFileSentInBy(
        {
          civilClaimant: {
            id: 'claimant_id',
            name: 'Bótakröfuhafi',
            appealSpokespersonName: 'Lóa Lögmaður',
            appealSpokespersonIsLawyer: true,
          } as never,
          files: [],
        },
        {
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
        },
      ),
    ).toBe('Lögmaður sendi inn')
  })

  it('should group a civil-claimant greinargerð under the claimant', () => {
    const theCaseWithClaimant = {
      ...withFiledStatement([], { civilClaimantId: 'claimant_id' }),
      civilClaimants: [
        {
          id: 'claimant_id',
          name: 'Bótakröfuhafi',
          appealSpokespersonName: 'Lóa Lögmaður',
          appealSpokespersonIsLawyer: true,
        },
      ],
      caseFiles: [
        {
          id: 'cc-statement',
          civilClaimantId: 'claimant_id',
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          created: '2026-06-05T13:34:00.000Z',
          name: 'cc-statement.pdf',
          submittedBy: 'Gamli Lögmaður',
        },
      ],
    } as WorkingCase

    const groups = getVerdictAppealFileGroups(
      theCaseWithClaimant,
      mockUser(UserRole.PROSECUTOR),
    )

    expect(groups).toHaveLength(1)
    expect(getVerdictAppealFileGroupKey(groups[0])).toBe('claimant_id')
    expect(getVerdictAppealFileGroupTitle(groups[0])).toBe('Bótakröfuhafi')
    expect(getVerdictAppealFileSentInBy(groups[0], groups[0].files[0])).toBe(
      'Lögmaður (GL) sendi inn',
    )
  })

  it('should not label an unnamed civil claimant as the prosecution', () => {
    const theCaseWithClaimant = {
      ...withFiledStatement([], { civilClaimantId: 'claimant_id' }),
      civilClaimants: [
        {
          id: 'claimant_id',
          name: null,
          appealSpokespersonName: 'Lóa Lögmaður',
          appealSpokespersonIsLawyer: true,
        },
      ],
      caseFiles: [
        {
          id: 'cc-statement',
          civilClaimantId: 'claimant_id',
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          created: '2026-06-05T13:34:00.000Z',
          name: 'cc-statement.pdf',
        },
      ],
    } as WorkingCase

    const groups = getVerdictAppealFileGroups(
      theCaseWithClaimant,
      mockUser(UserRole.PROSECUTOR),
    )

    expect(groups).toHaveLength(1)
    expect(getVerdictAppealFileGroupTitle(groups[0])).toBe('Bótakröfuhafi')
    expect(getVerdictAppealFileGroupTitle(groups[0])).not.toBe('Ákæruvaldið')
  })

  it('should hide a statement uploaded after the party already filed', () => {
    const groups = getVerdictAppealFileGroups(
      withFiledStatement(
        [
          file(
            'filed-statement',
            'own_client_id',
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            '2026-06-05T13:34:00.000Z',
          ),
          file(
            'orphan-statement',
            'own_client_id',
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            '2026-06-05T15:00:00.000Z',
          ),
        ],
        { defendantId: 'own_client_id' },
        '2026-06-05T14:00:00.000Z',
      ),
      mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].files.map((f) => f.id)).toEqual(['filed-statement'])
  })

  it('should put the prosecution greinargerð in its own group', () => {
    const groups = getVerdictAppealFileGroups(
      withFiledStatement(
        [
          {
            id: 'pros-statement',
            category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
            created: '2026-06-05T13:34:00.000Z',
            name: 'pros-statement.pdf',
          },
        ],
        {},
      ),
      mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
    )

    expect(groups).toHaveLength(1)
    expect(getVerdictAppealFileGroupKey(groups[0])).toBe('prosecution')
    expect(getVerdictAppealFileGroupTitle(groups[0])).toBe('Ákæruvaldið')
    expect(getVerdictAppealFileSentInBy(groups[0], groups[0].files[0])).toBe(
      'Ákærandi sendi inn',
    )
  })
})

describe('canViewVerdictAppealFile', () => {
  it('rejects a declaration attachment that belongs to a ruling-order appeal', () => {
    expect(
      canViewVerdictAppealFile(
        { id: 'case_id', type: CaseType.INDICTMENT } as WorkingCase,
        [CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE],
        {
          category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
          defendantId: 'd1',
          rulingFileId: 'ruling_order_id',
        },
        mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
      ),
    ).toBe(false)
  })
})

describe('canViewVerdictAppealStatementFile', () => {
  const workingCase = {
    defendants: [
      {
        id: 'own_client_id',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: '1111111111',
      },
    ],
    verdictAppealCase: {
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId: 'own_client_id',
          created: '2026-06-05T14:00:00.000Z',
        },
      ],
    },
  } as WorkingCase

  const statement = {
    category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    defendantId: 'own_client_id',
    created: '2026-06-05T13:34:00.000Z',
  }

  it.each([UserRole.COURT_OF_APPEALS_JUDGE, UserRole.PROSECUTOR])(
    'allows %s',
    (role) => {
      expect(
        canViewVerdictAppealStatementFile(
          workingCase,
          statement,
          mockUser(role),
        ),
      ).toBe(true)
    },
  )

  it('allows a confirmed appeal defender', () => {
    expect(
      canViewVerdictAppealStatementFile(workingCase, statement, {
        id: 'user_id',
        role: UserRole.DEFENDER,
        nationalId: '1111111111',
      } as User),
    ).toBe(true)
  })

  it('rejects a defence user without appeal or case-file access', () => {
    expect(
      canViewVerdictAppealStatementFile(workingCase, statement, {
        id: 'user_id',
        role: UserRole.DEFENDER,
        nationalId: '9999999999',
      } as User),
    ).toBe(false)
  })

  it('rejects district court users', () => {
    expect(
      canViewVerdictAppealStatementFile(
        workingCase,
        statement,
        mockUser(UserRole.DISTRICT_COURT_JUDGE),
      ),
    ).toBe(false)
  })
})

describe('canDefenceUserAccessVerdictAppealFiles', () => {
  it('is false for a confirmed district spokesperson without case-file access', () => {
    expect(
      canDefenceUserAccessVerdictAppealFiles(
        {
          civilClaimants: [
            {
              id: 'c1',
              hasSpokesperson: true,
              isSpokespersonConfirmed: true,
              caseFilesSharedWithSpokesperson: false,
              spokespersonNationalId: '1111111111',
            },
          ],
        },
        {
          id: 'user_id',
          role: UserRole.DEFENDER,
          nationalId: '1111111111',
        } as User,
      ),
    ).toBe(false)
  })
})

describe('hasStandingVerdictAppeal', () => {
  it('is true for an appealed verdict appeal', () => {
    expect(
      hasStandingVerdictAppeal({
        appealState: AppealCaseState.APPEALED,
      }),
    ).toBe(true)
  })

  it('is false when the verdict appeal has been withdrawn', () => {
    expect(
      hasStandingVerdictAppeal({
        appealState: AppealCaseState.WITHDRAWN,
      }),
    ).toBe(false)
  })

  it('is false when there is no verdict appeal', () => {
    expect(hasStandingVerdictAppeal(null)).toBe(false)
    expect(hasStandingVerdictAppeal(undefined)).toBe(false)
  })
})

describe('showsAppealSummonses', () => {
  const appealed = {
    verdictAppealCase: {
      id: 'verdict_appeal_id',
      appealType: AppealCaseType.VERDICT,
      appealState: AppealCaseState.APPEALED,
    },
  } as WorkingCase

  it('shows the summonses to the public prosecution office on a verdict appeal', () => {
    expect(
      showsAppealSummonses(
        appealed,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(true)
  })

  it('shows nothing before the verdict is appealed', () => {
    expect(
      showsAppealSummonses(
        { verdictAppealCase: null } as WorkingCase,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(false)
  })

  it('shows nothing when the verdict appeal has been withdrawn', () => {
    expect(
      showsAppealSummonses(
        {
          verdictAppealCase: {
            id: 'verdict_appeal_id',
            appealType: AppealCaseType.VERDICT,
            appealState: AppealCaseState.WITHDRAWN,
          },
        } as WorkingCase,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(false)
  })

  it('shows the summonses to a prosecutor at the public prosecutor office', () => {
    expect(showsAppealSummonses(appealed, publicProsecutorUser())).toBe(true)
  })

  // Defenders never see a summons. District prosecutors keep their own
  // overview.
  it.each([UserRole.DEFENDER, UserRole.PROSECUTOR])(
    'shows nothing to %s outside the public prosecutor office',
    (role) => {
      expect(showsAppealSummonses(appealed, mockUser(role))).toBe(false)
    },
  )

  it.each([UserRole.COURT_OF_APPEALS_JUDGE, UserRole.DISTRICT_COURT_JUDGE])(
    'shows sent summonses to %s',
    (role) => {
      expect(
        showsAppealSummonses(
          {
            verdictAppealCase: {
              ...appealed.verdictAppealCase,
              sentAppealSummonses: [{ id: 'sent' }],
            },
          } as WorkingCase,
          mockUser(role),
        ),
      ).toBe(true)
    },
  )

  it.each([UserRole.COURT_OF_APPEALS_JUDGE, UserRole.DISTRICT_COURT_JUDGE])(
    'hides the summons block from %s when none have been sent',
    (role) => {
      expect(showsAppealSummonses(appealed, mockUser(role))).toBe(false)
    },
  )
})

describe('getAppealSummonsRows', () => {
  it.each([UserRole.COURT_OF_APPEALS_JUDGE, UserRole.DISTRICT_COURT_JUDGE])(
    'returns only the sent summonses for %s',
    (role) => {
      const sent = [{ id: 'sent' }]
      const draft = [{ id: 'draft' }]

      expect(
        getAppealSummonsRows(
          {
            verdictAppealCase: {
              appealSummonses: draft,
              sentAppealSummonses: sent,
            },
          } as WorkingCase,
          mockUser(role),
        ),
      ).toEqual(sent)
    },
  )

  it('returns all summonses for staff', () => {
    const summonses = [{ id: 'draft' }]

    expect(
      getAppealSummonsRows(
        {
          verdictAppealCase: {
            appealSummonses: summonses,
            sentAppealSummonses: [{ id: 'sent' }],
          },
        } as WorkingCase,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toEqual(summonses)
  })
})

describe('canConfirmAppealSummonsRow', () => {
  it('lets a public prosecution prosecutor confirm a draft', () => {
    expect(canConfirmAppealSummonsRow({}, publicProsecutorUser())).toBe(true)
  })

  it('does not let staff confirm', () => {
    expect(
      canConfirmAppealSummonsRow(
        {},
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(false)
  })

  it('does not offer confirm once the summons is confirmed', () => {
    expect(
      canConfirmAppealSummonsRow(
        { confirmedDate: '2026-06-05T09:15:00.000Z' },
        publicProsecutorUser(),
      ),
    ).toBe(false)
  })
})

describe('getAppealSummonsConfirmedBy', () => {
  const confirmedDate = '2026-06-05T09:15:00.000Z'

  it('names the confirming prosecutor by initials', () => {
    expect(
      getAppealSummonsConfirmedBy({
        confirmedDate,
        confirmedBy: { id: 'user_id', name: 'Prosecutor Confirming One' },
      }),
    ).toBe('Saksóknari (PO) staðfesti')
  })

  it('falls back to the role when the prosecutor is not known', () => {
    expect(getAppealSummonsConfirmedBy({ confirmedDate })).toBe(
      'Saksóknari staðfesti',
    )
  })

  it('says nothing for a draft', () => {
    expect(getAppealSummonsConfirmedBy({})).toBeUndefined()
  })
})

describe('formatAppealProcessDateTime', () => {
  it('formats the date and time', () => {
    expect(formatAppealProcessDateTime('2026-06-05T09:15:00.000Z')).toMatch(
      /^05\.06\.2026 kl\. \d{2}:\d{2}$/,
    )
  })

  it('returns undefined when there is no date', () => {
    expect(formatAppealProcessDateTime(null)).toBeUndefined()
    expect(formatAppealProcessDateTime(undefined)).toBeUndefined()
  })
})

describe('getProsecutionVerdictAppealCaseFiles', () => {
  const defenderNationalId = '1111111111'

  const file = (
    id: string,
    created: string,
    overrides: Partial<CaseFile> = {},
  ): CaseFile => ({
    id,
    name: `${id}.pdf`,
    category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    created,
    ...overrides,
  })

  const theCase = (
    caseFiles: CaseFile[],
    caseFilesSharedWithDefender = true,
  ): WorkingCase =>
    ({
      id: 'case_id',
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: 'defendant_id',
          name: 'Gervimaður Prófsson',
          isDefenderChoiceConfirmed: true,
          caseFilesSharedWithDefender,
          defenderNationalId,
        },
      ],
      caseFiles,
    } as WorkingCase)

  const prosecutionCaseFiles = [
    file('later', '2026-06-05T13:34:00.000Z'),
    file('earlier', '2026-06-04T13:34:00.000Z'),
  ]

  const defender = {
    id: 'user_id',
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
  } as User

  it.each([
    [
      'public prosecution office staff',
      mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
    ],
    ['a prosecutor of the public prosecution office', publicProsecutorUser()],
    ['a district prosecutor', mockUser(UserRole.PROSECUTOR)],
    ['the court of appeals', mockUser(UserRole.COURT_OF_APPEALS_JUDGE)],
    ['a defender with access to the case files', defender],
  ])(
    'lists the prosecution case files, oldest first, for %s',
    (_name, user) => {
      expect(
        getProsecutionVerdictAppealCaseFiles(
          theCase(prosecutionCaseFiles),
          user,
        ).map((f) => f.id),
      ).toEqual(['earlier', 'later'])
    },
  )

  it('lists nothing for a defender without access to the case files', () => {
    expect(
      getProsecutionVerdictAppealCaseFiles(
        theCase(prosecutionCaseFiles, false),
        defender,
      ),
    ).toEqual([])
  })

  it('lists nothing for a district court user', () => {
    expect(
      getProsecutionVerdictAppealCaseFiles(
        theCase(prosecutionCaseFiles),
        mockUser(UserRole.DISTRICT_COURT_JUDGE),
      ),
    ).toEqual([])
  })

  it('leaves out files of other categories', () => {
    expect(
      getProsecutionVerdictAppealCaseFiles(
        theCase([
          file('prosecution_case_file', '2026-06-04T13:34:00.000Z'),
          file('statement', '2026-06-04T13:36:00.000Z', {
            category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
          }),
        ]),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ).map((f) => f.id),
    ).toEqual(['prosecution_case_file'])
  })
})

describe('canShowAddVerdictAppealFiles', () => {
  const sentSummons = {
    id: 'sent_summons_id',
    sentToCourtOfAppealsDate: '2026-06-01T10:00:00.000Z',
  }
  const unsentSummons = { id: 'unsent_summons_id' }

  const withAppeal = (
    appealState: AppealCaseState,
    appealSummonses: { id: string; sentToCourtOfAppealsDate?: string }[] = [
      sentSummons,
    ],
  ): WorkingCase =>
    ({
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState,
        appealSummonses,
      },
    } as WorkingCase)

  const features = [Feature.INDICTMENT_APPEAL]

  it('offers the button to public prosecution office staff on an open appeal with a summons sent to the court of appeals', () => {
    expect(
      canShowAddVerdictAppealFiles(
        withAppeal(AppealCaseState.RECEIVED),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        features,
      ),
    ).toBe(true)
  })

  it('hides the button while no appeal summons has been sent to the court of appeals', () => {
    expect(
      canShowAddVerdictAppealFiles(
        withAppeal(AppealCaseState.APPEALED, [unsentSummons]),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        features,
      ),
    ).toBe(false)
  })

  it('hides the button from a prosecutor of the public prosecution office', () => {
    expect(
      canShowAddVerdictAppealFiles(
        withAppeal(AppealCaseState.RECEIVED),
        publicProsecutorUser(),
        features,
      ),
    ).toBe(false)
  })

  it('hides the button while the feature is hidden', () => {
    expect(
      canShowAddVerdictAppealFiles(
        withAppeal(AppealCaseState.RECEIVED),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        [],
      ),
    ).toBe(false)
  })
})

describe('canShowIssueAppealSummons', () => {
  it('offers the button to public prosecution office staff on a verdict appeal', () => {
    expect(
      canShowIssueAppealSummons(
        {
          verdictAppealCase: {
            id: 'verdict_appeal_id',
            appealType: AppealCaseType.VERDICT,
            appealState: AppealCaseState.APPEALED,
          },
        } as WorkingCase,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(true)
  })

  it('hides the button when the verdict appeal has been withdrawn', () => {
    expect(
      canShowIssueAppealSummons(
        {
          verdictAppealCase: {
            id: 'verdict_appeal_id',
            appealType: AppealCaseType.VERDICT,
            appealState: AppealCaseState.WITHDRAWN,
          },
        } as WorkingCase,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toBe(false)
  })

  it.each([UserRole.DEFENDER, UserRole.COURT_OF_APPEALS_JUDGE])(
    'hides the button from %s',
    (role) => {
      expect(
        canShowIssueAppealSummons(
          {
            verdictAppealCase: {
              id: 'verdict_appeal_id',
              appealType: AppealCaseType.VERDICT,
              appealState: AppealCaseState.APPEALED,
            },
          } as WorkingCase,
          mockUser(role),
        ),
      ).toBe(false)
    },
  )
})

describe('formatAppealSummonsSentToCourtOfAppealsTooltip', () => {
  it('formats the send date', () => {
    expect(
      formatAppealSummonsSentToCourtOfAppealsTooltip(
        '2026-06-10T10:00:00.000Z',
      ),
    ).toBe('Sent til Landsréttar 10.06.2026')
  })

  it('returns undefined when there is no date', () => {
    expect(formatAppealSummonsSentToCourtOfAppealsTooltip(null)).toBeUndefined()
  })
})

describe('getAppealSummonsMenuItems', () => {
  it('offers edit, open and delete on a draft for staff', () => {
    expect(
      getAppealSummonsMenuItems(
        {},
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
      ).map((item) => item.title),
    ).toEqual(['Breyta', 'Opna í nýjum flipa', 'Eyða'])
  })

  it('offers send to service, send to CoA, edit, open and delete on a confirmed summons for staff', () => {
    expect(
      getAppealSummonsMenuItems(
        { confirmedDate: '2026-06-05T09:15:00.000Z' },
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
      ).map((item) => item.title),
    ).toEqual([
      'Senda í birtingu',
      'Senda til Landsréttar',
      'Breyta',
      'Opna í nýjum flipa',
      'Eyða',
    ])
  })

  it('hides edit and delete once the summons has been sent to the court of appeals', () => {
    expect(
      getAppealSummonsMenuItems(
        { sentToCourtOfAppealsDate: '2026-06-10T10:00:00.000Z' },
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
      ).map((item) => item.title),
    ).toEqual(['Senda í birtingu', 'Opna í nýjum flipa'])
  })

  it('offers only open to a public prosecution prosecutor', () => {
    expect(
      getAppealSummonsMenuItems(
        {},
        publicProsecutorUser(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn(),
      ).map((item) => item.title),
    ).toEqual(['Opna í nýjum flipa'])
  })

  it.each([UserRole.COURT_OF_APPEALS_JUDGE, UserRole.DISTRICT_COURT_JUDGE])(
    'offers only open to %s once sent',
    (role) => {
      expect(
        getAppealSummonsMenuItems(
          { sentToCourtOfAppealsDate: '2026-06-10T10:00:00.000Z' },
          mockUser(role),
          jest.fn(),
          jest.fn(),
          jest.fn(),
          jest.fn(),
          jest.fn(),
        ).map((item) => item.title),
      ).toEqual(['Opna í nýjum flipa'])
    },
  )
})

describe('getAppealSummonsServiceRecipientOptions', () => {
  it('lists defendants on the summons and civil claimants on the case', () => {
    expect(
      getAppealSummonsServiceRecipientOptions(
        {
          defendants: [{ defendantId: 'd1' } as never],
          services: [{ civilClaimantId: 'c1' } as never],
        },
        [{ id: 'd1', name: 'Jón Jónsson', nationalId: '0000000000' } as never],
        [
          {
            id: 'c1',
            name: 'Binni',
            nationalId: '1111111111',
          } as never,
          { id: 'c2', name: 'Bína', nationalId: '2222222222' } as never,
        ],
      ),
    ).toEqual([
      {
        key: 'defendant-d1',
        label: 'Dómfelldi Jón Jónsson',
        defendantId: 'd1',
        alreadySent: false,
        missingNationalId: false,
      },
      {
        key: 'civilClaimant-c1',
        label: 'Binni',
        civilClaimantId: 'c1',
        alreadySent: true,
        missingNationalId: false,
      },
      {
        key: 'civilClaimant-c2',
        label: 'Bína',
        civilClaimantId: 'c2',
        alreadySent: false,
        missingNationalId: false,
      },
    ])
  })

  it('marks recipients without a national id as ineligible', () => {
    expect(
      getAppealSummonsServiceRecipientOptions(
        {
          defendants: [
            { defendantId: 'd1' } as never,
            { defendantId: 'd2' } as never,
          ],
          services: [],
        },
        [
          { id: 'd1', name: 'Jón', nationalId: '0000000000' } as never,
          { id: 'd2', name: 'Gunna', noNationalId: true } as never,
        ],
        [{ id: 'c1', name: 'Binni' } as never],
      ),
    ).toEqual([
      {
        key: 'defendant-d1',
        label: 'Dómfelldi Jón',
        defendantId: 'd1',
        alreadySent: false,
        missingNationalId: false,
      },
      {
        key: 'defendant-d2',
        label: 'Dómfelldi Gunna (vantar kennitölu)',
        defendantId: 'd2',
        alreadySent: false,
        missingNationalId: true,
      },
      {
        key: 'civilClaimant-c1',
        label: 'Binni (vantar kennitölu)',
        civilClaimantId: 'c1',
        alreadySent: false,
        missingNationalId: true,
      },
    ])
  })
})

describe('getAppealSummonsServiceBanners', () => {
  it('returns an info banner per service row that is still waiting', () => {
    expect(
      getAppealSummonsServiceBanners({
        defendants: [{ id: 'd1', name: 'Jón Jónsson' }],
        verdictAppealCase: {
          appealSummonses: [
            {
              id: 'summons',
              services: [
                {
                  id: 's1',
                  defendantId: 'd1',
                  sentToServiceDate: '2026-06-05T09:20:00.000Z',
                },
              ],
            },
          ],
        },
      } as WorkingCase),
    ).toEqual([
      {
        key: 's1',
        type: 'info',
        title: 'Áfrýjunarstefna bíður birtingar – Jón Jónsson',
        message: expect.stringContaining('Send í birtingu'),
      },
    ])
  })

  it('uses legal-paper wording when served via Lögbirtingablaðið', () => {
    expect(
      getAppealSummonsServiceBanners({
        defendants: [{ id: 'd1', name: 'Jón Jónsson' }],
        verdictAppealCase: {
          appealSummonses: [
            {
              id: 'summons',
              services: [
                {
                  id: 's1',
                  defendantId: 'd1',
                  sentToServiceDate: '2026-06-05T09:20:00.000Z',
                  serviceDate: '2026-06-10T00:00:00.000Z',
                  serviceStatus: VerdictServiceStatus.LEGAL_PAPER,
                },
              ],
            },
          ],
        },
      } as WorkingCase),
    ).toEqual([
      {
        key: 's1',
        type: 'success',
        title: 'Áfrýjunarstefna birt í Lögbirtingablaðinu – Jón Jónsson',
        message: expect.stringContaining('Birt í Lögbirtingablaðinu'),
      },
    ])
  })

  it('shows who served the summons and the police comment when served', () => {
    const [banner] = getAppealSummonsServiceBanners({
      defendants: [{ id: 'd1', name: 'Jón Jónsson' }],
      verdictAppealCase: {
        appealSummonses: [
          {
            id: 'summons',
            services: [
              {
                id: 's1',
                defendantId: 'd1',
                sentToServiceDate: '2026-06-05T09:20:00.000Z',
                serviceDate: '2026-06-06T10:00:00.000Z',
                serviceStatus: VerdictServiceStatus.IN_PERSON,
                servedBy: 'Lögreglumaður 1',
                comment: 'Afhent á vinnustað',
              },
            ],
          },
        ],
      },
    } as WorkingCase)

    expect(banner.message).toMatch(/^Lögreglumaður 1 - 06\.06\.2026 kl\. /)
    expect(banner.details).toEqual(['Afhent á vinnustað'])
  })

  it('says when a summons was served on a party with no name for who served it', () => {
    const [banner] = getAppealSummonsServiceBanners({
      civilClaimants: [{ id: 'c1', name: 'Binni' }],
      verdictAppealCase: {
        appealSummonses: [
          {
            id: 'summons',
            services: [
              {
                id: 's1',
                civilClaimantId: 'c1',
                sentToServiceDate: '2026-06-05T09:20:00.000Z',
                serviceDate: '2026-06-06T10:00:00.000Z',
                serviceStatus: VerdictServiceStatus.IN_PERSON,
              },
            ],
          },
        ],
      },
    } as WorkingCase)

    expect(banner).toEqual({
      key: 's1',
      type: 'success',
      title: 'Áfrýjunarstefna birt – Binni',
      message: expect.stringMatching(/^Birt 06\.06\.2026 kl\. /),
      details: [],
    })
  })

  it('names only a lawyer settled before the Court of Appeals', () => {
    const servedOnDefender = (id: string, party: object) => ({
      id,
      ...party,
      sentToServiceDate: '2026-06-05T09:20:00.000Z',
      serviceDate: '2026-06-06T10:00:00.000Z',
      serviceStatus: VerdictServiceStatus.DEFENDER,
    })

    const banners = getAppealSummonsServiceBanners(
      {
        defendants: [
          {
            id: 'confirmed',
            defenderNationalId: 'district',
            appealDefenderNationalId: 'appeal',
            isAppealDefenderConfirmed: true,
          },
          {
            id: 'requested',
            defenderNationalId: 'district',
            appealDefenderNationalId: 'appeal',
            isAppealDefenderConfirmed: false,
          },
          {
            id: 'waived',
            appealDefenderNationalId: 'appeal',
            isAppealDefenderConfirmed: true,
            isAppealDefenderWaived: true,
          },
        ],
        civilClaimants: [
          {
            id: 'claimant',
            spokespersonNationalId: 'district',
            appealSpokespersonNationalId: 'spokesperson',
            isAppealSpokespersonConfirmed: true,
          },
        ],
        verdictAppealCase: {
          appealSummonses: [
            {
              id: 'summons',
              services: [
                servedOnDefender('s1', { defendantId: 'confirmed' }),
                servedOnDefender('s2', { defendantId: 'requested' }),
                servedOnDefender('s3', { defendantId: 'waived' }),
                servedOnDefender('s4', { civilClaimantId: 'claimant' }),
              ],
            },
          ],
        },
      } as WorkingCase,
      [
        { nationalId: 'district', name: 'Héraðs', practice: 'H' },
        { nationalId: 'appeal', name: 'Lára Lögmaður', practice: 'Stofan' },
        { nationalId: 'spokesperson', name: 'Tala Maður', practice: 'T' },
      ] as Lawyer[],
    )

    expect(banners.map((banner) => banner.details)).toEqual([
      ['Birt fyrir verjanda - Lára Lögmaður Stofan'],
      ['Birt fyrir verjanda'],
      ['Birt fyrir verjanda'],
      ['Birt fyrir verjanda - Tala Maður T'],
    ])
  })

  it('shows an error banner when service failed', () => {
    expect(
      getAppealSummonsServiceBanners({
        defendants: [{ id: 'd1', name: 'Jón Jónsson' }],
        verdictAppealCase: {
          appealSummonses: [
            {
              id: 'summons',
              services: [
                {
                  id: 's1',
                  defendantId: 'd1',
                  sentToServiceDate: '2026-06-05T09:20:00.000Z',
                  serviceStatus: VerdictServiceStatus.FAILED,
                  comment: 'Fannst ekki',
                },
              ],
            },
          ],
        },
      } as WorkingCase),
    ).toEqual([
      {
        key: 's1',
        type: 'error',
        title: 'Birting áfrýjunarstefnu mistókst – Jón Jónsson',
        message: 'Fannst ekki',
      },
    ])
  })
})

describe('getAppealSummonsServiceCertificateRows', () => {
  const workingCase = {
    defendants: [
      { id: 'd1', name: 'Fyrri Prófunarson' },
      { id: 'd2', name: 'Seinni Prófunarson' },
      { id: 'd3', name: 'Þriðji Prófunarson' },
    ],
    civilClaimants: [{ id: 'c1', name: 'Krafa Kröfudóttir' }],
  } as WorkingCase

  const summons = {
    services: [
      {
        id: 'failed',
        defendantId: 'd1',
        serviceStatus: VerdictServiceStatus.FAILED,
        serviceDate: '2026-06-06T10:00:00.000Z',
      },
      { id: 'pending', defendantId: 'd3' },
      {
        id: 'served',
        defendantId: 'd2',
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate: '2026-06-06T10:00:00.000Z',
      },
      {
        id: 'legal_paper',
        civilClaimantId: 'c1',
        serviceStatus: VerdictServiceStatus.LEGAL_PAPER,
        serviceDate: '2026-06-10T12:00:00.000Z',
      },
    ],
  }

  it('lists a certificate per recipient the summons was served on', () => {
    expect(
      getAppealSummonsServiceCertificateRows(
        workingCase,
        summons,
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      ),
    ).toEqual([
      {
        serviceId: 'served',
        title: 'Birtingarvottorð áfrýjunarstefnu Seinni Prófunarson.pdf',
        servedAt: expect.stringMatching(/^06\.06\.2026 kl\. \d{2}:\d{2}$/),
      },
      {
        serviceId: 'legal_paper',
        title: 'Birtingarvottorð áfrýjunarstefnu Krafa Kröfudóttir.pdf',
        servedAt: '10.06.2026',
      },
    ])
  })
})

describe('getAppealAppointmentLetters', () => {
  const appealedCase = (fields: Partial<WorkingCase> = {}): WorkingCase =>
    ({
      id: 'case_id',
      type: CaseType.INDICTMENT,
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
      },
      defendants: [
        {
          id: 'defendant_id',
          name: 'Gervimaður Jónsson',
          isAppealDefenderConfirmed: true,
          appealDefenderName: 'Þórður Prufuson',
        },
      ],
      civilClaimants: [],
      ...fields,
    } as WorkingCase)

  const coaUser = mockUser(UserRole.COURT_OF_APPEALS_REGISTRAR)

  it('offers a letter for each confirmed advocate', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          civilClaimants: [
            {
              id: 'claimant_id',
              isAppealSpokespersonConfirmed: true,
              appealSpokespersonName: 'Brynjar Sveinsson',
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([
      {
        key: 'defendant-defendant_id',
        fileName: 'Skipunarbréf Þórður Prufuson.pdf',
        buttonLabel: 'Skipunarbréf Þórður Prufuson - PDF',
        elementId: [
          'defendant',
          'defendant_id',
          'Skipunarbréf Þórður Prufuson.pdf',
        ],
      },
      {
        key: 'civilClaimant-claimant_id',
        fileName: 'Skipunarbréf Brynjar Sveinsson.pdf',
        buttonLabel: 'Skipunarbréf Brynjar Sveinsson - PDF',
        elementId: [
          'civilClaimant',
          'claimant_id',
          'Skipunarbréf Brynjar Sveinsson.pdf',
        ],
      },
    ])
  })

  it('offers nothing for an advocate the court has not confirmed', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          defendants: [
            {
              id: 'defendant_id',
              name: 'Gervimaður Jónsson',
              isAppealDefenderConfirmed: false,
              appealDefenderName: 'Þórður Prufuson',
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  // "Ákærði óskar ekki eftir verjanda": the screen confirms the answer while
  // clearing the name, so confirmed alone does not mean somebody was appointed.
  it('offers nothing for a defendant who waived a defender', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          defendants: [
            {
              id: 'defendant_id',
              name: 'Gervimaður Jónsson',
              isAppealDefenderConfirmed: true,
              isAppealDefenderWaived: true,
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  // The screen clears the name when the waiver is ticked, but the API takes
  // the waiver on its own - so a confirmed, named defender can sit under a
  // waiver, and there is nobody to appoint.
  it('offers nothing for a waived defendant who still names a defender', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          defendants: [
            {
              id: 'defendant_id',
              name: 'Gervimaður Jónsson',
              isAppealDefenderConfirmed: true,
              isAppealDefenderWaived: true,
              appealDefenderName: 'Þórður Prufuson',
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  it('offers nothing for a spokesperson the court has not confirmed', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          defendants: [],
          civilClaimants: [
            {
              id: 'claimant_id',
              isAppealSpokespersonConfirmed: false,
              appealSpokespersonName: 'Brynjar Sveinsson',
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  // A réttargæslumaður is appointed by the court; a lögmaður is hired by the
  // claimant, and the court does not appoint what it did not choose.
  it('offers nothing for a lawyer the claimant engaged', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          defendants: [],
          civilClaimants: [
            {
              id: 'claimant_id',
              isAppealSpokespersonConfirmed: true,
              appealSpokespersonIsLawyer: true,
              appealSpokespersonName: 'Brynjar Sveinsson',
            },
          ],
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  it('offers nothing once the appeal is withdrawn', () => {
    expect(
      getAppealAppointmentLetters(
        appealedCase({
          verdictAppealCase: {
            id: 'verdict_appeal_id',
            appealType: AppealCaseType.VERDICT,
            appealState: AppealCaseState.WITHDRAWN,
          },
        } as Partial<WorkingCase>),
        coaUser,
      ),
    ).toEqual([])
  })

  // The office prosecutes the appeal and is copied on every letter: its staff
  // and its prosecutors alike.
  it.each([
    ['staff', mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF)],
    [
      'prosecutors',
      {
        ...mockUser(UserRole.PROSECUTOR),
        institution: {
          ...mockUser(UserRole.PROSECUTOR).institution,
          type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        },
      } as User,
    ],
  ])(
    "offers every letter to the public prosecution office's %s",
    (_n, user) => {
      expect(
        getAppealAppointmentLetters(
          appealedCase({
            civilClaimants: [
              {
                id: 'claimant_id',
                isAppealSpokespersonConfirmed: true,
                appealSpokespersonName: 'Brynjar Sveinsson',
              },
            ],
          } as Partial<WorkingCase>),
          user,
        ).map((row) => row.key),
      ).toEqual(['defendant-defendant_id', 'civilClaimant-claimant_id'])
    },
  )

  describe('for a defence user', () => {
    // A defence user is tied to a party by district confirmation or by the
    // court of appeals' confirmed appeal appointment for that party.
    const defender = {
      ...mockUser(UserRole.DEFENDER),
      nationalId: '0101302989',
    }

    const twoParties = appealedCase({
      defendants: [
        {
          id: 'own_client_id',
          isDefenderChoiceConfirmed: true,
          defenderNationalId: '0101302989',
          isAppealDefenderConfirmed: true,
          appealDefenderName: 'Þórður Prufuson',
        },
        {
          id: 'other_client_id',
          isDefenderChoiceConfirmed: true,
          defenderNationalId: '0909713459',
          isAppealDefenderConfirmed: true,
          appealDefenderName: 'Lára Lögmann',
        },
      ],
      civilClaimants: [
        {
          id: 'own_claimant_id',
          hasSpokesperson: true,
          isSpokespersonConfirmed: true,
          spokespersonNationalId: '0101302989',
          isAppealSpokespersonConfirmed: true,
          appealSpokespersonName: 'Brynjar Sveinsson',
        },
        {
          id: 'other_claimant_id',
          hasSpokesperson: true,
          isSpokespersonConfirmed: true,
          spokespersonNationalId: '0909713459',
          isAppealSpokespersonConfirmed: true,
          appealSpokespersonName: 'Sólveig Hreinsdóttir',
        },
      ],
    } as Partial<WorkingCase>)

    // The defence answers every civil claim on the case, so a defender sees
    // every spokesperson's letter - but not another accused's defender's.
    it("offers their client's letter and every spokesperson's, and no other", () => {
      expect(
        getAppealAppointmentLetters(twoParties, defender).map((row) => row.key),
      ).toEqual([
        'defendant-own_client_id',
        'civilClaimant-own_claimant_id',
        'civilClaimant-other_claimant_id',
      ])
    })

    it.each([
      ['an unconfirmed defender', { isDefenderChoiceConfirmed: false }],
      [
        'a waived appeal defender',
        {
          isDefenderChoiceConfirmed: false,
          isAppealDefenderConfirmed: true,
          isAppealDefenderWaived: true,
          appealDefenderNationalId: '0101302989',
        },
      ],
    ])(
      "offers a spokesperson who is %s on the case only their own claimant's letter",
      (_name, fields) => {
        expect(
          getAppealAppointmentLetters(
            {
              ...twoParties,
              defendants: [
                {
                  ...twoParties.defendants?.[0],
                  ...fields,
                } as Defendant,
              ],
            },
            defender,
          ).map((row) => row.key),
        ).toEqual(['civilClaimant-own_claimant_id'])
      },
    )

    it('offers nothing to a defender neither court has confirmed for the party', () => {
      expect(
        getAppealAppointmentLetters(
          appealedCase({
            defendants: [
              {
                id: 'defendant_id',
                isDefenderChoiceConfirmed: false,
                defenderNationalId: '0101302989',
                isAppealDefenderConfirmed: true,
                appealDefenderName: 'Þórður Prufuson',
                appealDefenderNationalId: '0909713459',
              },
            ],
          } as Partial<WorkingCase>),
          defender,
        ),
      ).toEqual([])
    })

    it.each([
      ['not confirmed', { isSpokespersonConfirmed: false }],
      ['not recorded', { hasSpokesperson: false }],
    ])(
      'offers nothing to a spokesperson the district court has %s without an appeal appointment',
      (_name, fields) => {
        expect(
          getAppealAppointmentLetters(
            appealedCase({
              defendants: [],
              civilClaimants: [
                {
                  id: 'claimant_id',
                  hasSpokesperson: true,
                  isSpokespersonConfirmed: true,
                  spokespersonNationalId: '0101302989',
                  isAppealSpokespersonConfirmed: false,
                  appealSpokespersonName: 'Brynjar Sveinsson',
                  ...fields,
                },
              ],
            } as Partial<WorkingCase>),
            defender,
          ),
        ).toEqual([])
      },
    )

    it('offers the letter on the court of appeals appointment alone', () => {
      expect(
        getAppealAppointmentLetters(
          appealedCase({
            defendants: [
              {
                id: 'defendant_id',
                isDefenderChoiceConfirmed: true,
                defenderNationalId: '0909713459',
                isAppealDefenderConfirmed: true,
                appealDefenderName: 'Þórður Prufuson',
                appealDefenderNationalId: '0101302989',
              },
            ],
          } as Partial<WorkingCase>),
          defender,
        ).map((row) => row.key),
      ).toEqual(['defendant-defendant_id'])
    })

    it('offers the letter to a confirmed appeal spokesperson alone', () => {
      expect(
        getAppealAppointmentLetters(
          appealedCase({
            defendants: [],
            civilClaimants: [
              {
                id: 'claimant_id',
                isAppealSpokespersonConfirmed: true,
                appealSpokespersonNationalId: '0101302989',
                appealSpokespersonName: 'Brynjar Sveinsson',
              },
            ],
          } as Partial<WorkingCase>),
          defender,
        ).map((row) => row.key),
      ).toEqual(['civilClaimant-claimant_id'])
    })
  })

  // A district prosecutor has no appeal section to show it in, and the court
  // of appeals' route does not admit them; nor does it admit the district
  // court.
  it.each([UserRole.PROSECUTOR, UserRole.DISTRICT_COURT_JUDGE])(
    'offers nothing to %s',
    (role) => {
      expect(
        getAppealAppointmentLetters(appealedCase(), mockUser(role)),
      ).toEqual([])
    },
  )
})

describe('getDistrictCourtVerdictAppealCaseFiles', () => {
  const file = (
    id: string,
    created: string,
    overrides: Partial<CaseFile> = {},
  ): CaseFile => ({
    id,
    name: `${id}.pdf`,
    category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
    created,
    ...overrides,
  })

  const theCase = {
    caseFiles: [
      file('later', '2026-06-05T13:34:00.000Z'),
      file('earlier', '2026-06-04T13:34:00.000Z'),
      file('other_category', '2026-06-04T13:35:00.000Z', {
        category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
      }),
      file('ruling_order_appeal', '2026-06-04T13:36:00.000Z', {
        rulingFileId: 'ruling_file_id',
      }),
    ],
  } as WorkingCase

  const defender = {
    id: 'user_id',
    role: UserRole.DEFENDER,
    nationalId: '1111111111',
  } as User

  it.each([
    ['the district court', mockUser(UserRole.DISTRICT_COURT_REGISTRAR), true],
    [
      'public prosecution office staff',
      mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      true,
    ],
    [
      'a prosecutor of the public prosecution office',
      publicProsecutorUser(),
      true,
    ],
    ['a district prosecutor', mockUser(UserRole.PROSECUTOR), false],
    ['the court of appeals', mockUser(UserRole.COURT_OF_APPEALS_JUDGE), false],
    ['a defender', defender, false],
  ])('lists them, oldest first, for %s: %s', (_name, user, listed) => {
    expect(
      getDistrictCourtVerdictAppealCaseFiles(theCase, user).map((f) => f.id),
    ).toEqual(listed ? ['earlier', 'later'] : [])
  })
})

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
