import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  ServiceRequirement,
  UserRole,
  VerdictAppealDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  canDefenderAcceptVerdictOf,
  canDefenderAppealVerdictOf,
  canDefenderFileVerdictStatementOf,
  canDefenderRequestVerdictAppealWithdrawalOf,
  canSpokespersonFileVerdictStatementOf,
  getAppealSpokespersonCivilClaimants,
  getVerdictAppealActions,
  isConfirmedAppealDefenderOf,
  isConfirmedDefenderOf,
} from './verdictAppealActions.logic'

describe('verdictAppealActions', () => {
  const defenderNationalId = '1111111111'
  const user = {
    id: 'user_id',
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
  } as User

  const defendant = (overrides: Partial<Defendant> = {}): Defendant =>
    ({
      id: 'defendant_id',
      isDefenderChoiceConfirmed: true,
      defenderNationalId,
      isVerdictAppealDeadlineExpired: false,
      verdict: {
        id: 'verdict_id',
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceDate: '2026-06-01T13:31:00.000Z',
      },
      ...overrides,
    } as Defendant)

  const theCase = (overrides: Partial<WorkingCase> = {}): WorkingCase =>
    ({
      id: 'case_id',
      state: CaseState.COMPLETED,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      ...overrides,
    } as WorkingCase)

  describe('isConfirmedDefenderOf', () => {
    it('should accept the confirmed defender', () => {
      expect(isConfirmedDefenderOf(user, defendant())).toBe(true)
    })

    it('should accept a formatted national id', () => {
      expect(
        isConfirmedDefenderOf(
          { ...user, nationalId: '111111-1111' },
          defendant(),
        ),
      ).toBe(true)
    })

    it('should reject a defender that has not been confirmed', () => {
      expect(
        isConfirmedDefenderOf(
          user,
          defendant({ isDefenderChoiceConfirmed: false }),
        ),
      ).toBe(false)
    })

    it('should reject another defender', () => {
      expect(
        isConfirmedDefenderOf(
          user,
          defendant({ defenderNationalId: '2222222222' }),
        ),
      ).toBe(false)
    })

    it('should reject a missing user', () => {
      expect(isConfirmedDefenderOf(undefined, defendant())).toBe(false)
    })
  })

  describe('canDefenderAppealVerdictOf', () => {
    it('should allow the confirmed defender of a served verdict within the deadline', () => {
      expect(canDefenderAppealVerdictOf(theCase(), defendant(), user)).toBe(
        true,
      )
    })

    it('should allow when the defendant was present and no service was needed', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({
            verdict: {
              id: 'verdict_id',
              serviceRequirement: ServiceRequirement.NOT_APPLICABLE,
            },
          }),
          user,
        ),
      ).toBe(true)
    })

    it('should refuse another defendant of the case', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({ defenderNationalId: '2222222222' }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse while the case is open', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase({ state: CaseState.RECEIVED }),
          defendant(),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a case that did not end in a verdict', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase({
            indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
          }),
          defendant(),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a verdict that has not been served', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({
            verdict: {
              id: 'verdict_id',
              serviceRequirement: ServiceRequirement.REQUIRED,
            },
          }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a default judgement', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({
            verdict: {
              id: 'verdict_id',
              serviceRequirement: ServiceRequirement.REQUIRED,
              serviceDate: '2026-06-01T13:31:00.000Z',
              isDefaultJudgement: true,
            },
          }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse once the appeal deadline has expired', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({ isVerdictAppealDeadlineExpired: true }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a verdict that has already been appealed', () => {
      expect(
        canDefenderAppealVerdictOf(
          theCase(),
          defendant({
            verdict: {
              id: 'verdict_id',
              serviceRequirement: ServiceRequirement.REQUIRED,
              serviceDate: '2026-06-01T13:31:00.000Z',
              appealDate: '2026-06-04T13:34:00.000Z',
            },
          }),
          user,
        ),
      ).toBe(false)
    })
  })

  describe('canDefenderRequestVerdictAppealWithdrawalOf', () => {
    const appealed = defendant({
      verdict: {
        id: 'verdict_id',
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceDate: '2026-06-01T13:31:00.000Z',
        appealDate: '2026-06-04T13:34:00.000Z',
      },
    })
    const appealedEvent = {
      id: 'appealed_id',
      defendantId: 'defendant_id',
      eventType: AppealEventType.APPEALED,
      userRole: UserRole.DEFENDER,
      created: '2026-06-04T13:34:00.000Z',
    }
    const requestedEvent = {
      id: 'requested_id',
      defendantId: 'defendant_id',
      eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
      userRole: UserRole.DEFENDER,
      created: '2026-06-09T09:00:00.000Z',
    }
    const appealedCase = theCase({
      verdictAppealCase: {
        id: 'appeal_case_id',
        appealState: AppealCaseState.APPEALED,
        appealEventLogs: [appealedEvent],
      },
    })

    it('should allow the confirmed defender of an appealed verdict', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          appealedCase,
          appealed,
          user,
        ),
      ).toBe(true)
    })

    it('should allow the defender the court of appeals confirmed', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          appealedCase,
          {
            ...appealed,
            defenderNationalId: '2222222222',
            isAppealDefenderConfirmed: true,
            appealDefenderNationalId: defenderNationalId,
          },
          user,
        ),
      ).toBe(true)
    })

    it('should refuse when the verdict has not been appealed', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          appealedCase,
          defendant(),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse without an appeal case to record the request on', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(theCase(), appealed, user),
      ).toBe(false)
    })

    it('should refuse another defendant of the case', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          appealedCase,
          { ...appealed, defenderNationalId: '2222222222' },
          user,
        ),
      ).toBe(false)
    })

    it('should refuse while a request waits on the office', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.APPEALED,
              appealEventLogs: [appealedEvent, requestedEvent],
            },
          }),
          appealed,
          user,
        ),
      ).toBe(false)
    })

    it('should allow a request on an appeal filed after an earlier one was withdrawn', () => {
      expect(
        canDefenderRequestVerdictAppealWithdrawalOf(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.APPEALED,
              appealEventLogs: [
                { ...appealedEvent, created: '2026-06-02T09:00:00.000Z' },
                { ...requestedEvent, created: '2026-06-02T10:00:00.000Z' },
                {
                  id: 'withdrawn_id',
                  defendantId: 'defendant_id',
                  eventType: AppealEventType.APPEAL_WITHDRAWN,
                  userRole: UserRole.PUBLIC_PROSECUTOR_STAFF,
                  created: '2026-06-03T09:00:00.000Z',
                },
                appealedEvent,
              ],
            },
          }),
          appealed,
          user,
        ),
      ).toBe(true)
    })

    it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
      'should refuse once the appeal is %s',
      (appealState) => {
        expect(
          canDefenderRequestVerdictAppealWithdrawalOf(
            theCase({
              verdictAppealCase: {
                id: 'appeal_case_id',
                appealState,
                appealEventLogs: [appealedEvent],
              },
            }),
            appealed,
            user,
          ),
        ).toBe(false)
      },
    )
  })

  describe('canDefenderAcceptVerdictOf', () => {
    const verdict = {
      id: 'verdict_id',
      serviceRequirement: ServiceRequirement.REQUIRED,
      serviceDate: '2026-06-01T13:31:00.000Z',
    }

    it('should allow the confirmed defender of a served verdict', () => {
      expect(canDefenderAcceptVerdictOf(theCase(), defendant(), user)).toBe(
        true,
      )
    })

    it('should allow while the defendant has taken the appeal period', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({
            verdict: {
              ...verdict,
              appealDecision: VerdictAppealDecision.POSTPONE,
            },
          }),
          user,
        ),
      ).toBe(true)
    })

    it('should refuse after the appeal deadline has passed', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({ isVerdictAppealDeadlineExpired: true }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a verdict that is already accepted', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({
            verdict: {
              ...verdict,
              appealDecision: VerdictAppealDecision.ACCEPT,
            },
          }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse an appealed verdict', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({
            verdict: { ...verdict, appealDate: '2026-06-04T13:34:00.000Z' },
          }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a verdict that has not been served', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({
            verdict: {
              id: 'verdict_id',
              serviceRequirement: ServiceRequirement.REQUIRED,
            },
          }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse another defendant of the case', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase(),
          defendant({ defenderNationalId: '2222222222' }),
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a case that did not end in a ruling', () => {
      expect(
        canDefenderAcceptVerdictOf(
          theCase({
            indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
          }),
          defendant(),
          user,
        ),
      ).toBe(false)
    })
  })

  describe('getVerdictAppealActions', () => {
    const verdict = {
      id: 'verdict_id',
      serviceRequirement: ServiceRequirement.REQUIRED,
      serviceDate: '2026-06-01T13:31:00.000Z',
    }

    it('should offer nothing while the feature is hidden', () => {
      expect(
        getVerdictAppealActions(theCase(), defendant(), user, false),
      ).toEqual([])
    })

    it('should offer to appeal or accept an appealable verdict', () => {
      expect(
        getVerdictAppealActions(theCase(), defendant(), user, true),
      ).toEqual(['APPEAL', 'ACCEPT'])
    })

    it('should offer nothing once the appeal deadline has passed', () => {
      expect(
        getVerdictAppealActions(
          theCase(),
          defendant({ isVerdictAppealDeadlineExpired: true }),
          user,
          true,
        ),
      ).toEqual([])
    })

    it('should still offer to appeal an accepted verdict within the deadline', () => {
      expect(
        getVerdictAppealActions(
          theCase(),
          defendant({
            verdict: {
              ...verdict,
              appealDecision: VerdictAppealDecision.ACCEPT,
            },
          }),
          user,
          true,
        ),
      ).toEqual(['APPEAL'])
    })

    it('should offer only to ask that an appealed verdict be withdrawn', () => {
      expect(
        getVerdictAppealActions(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.APPEALED,
            },
          }),
          defendant({
            verdict: { ...verdict, appealDate: '2026-06-04T13:34:00.000Z' },
          }),
          user,
          true,
        ),
      ).toEqual(['REQUEST_WITHDRAWAL'])
    })

    it('should offer nothing more once the withdrawal has been requested', () => {
      expect(
        getVerdictAppealActions(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.APPEALED,
              appealEventLogs: [
                {
                  id: 'appealed_id',
                  defendantId: 'defendant_id',
                  eventType: AppealEventType.APPEALED,
                  userRole: UserRole.DEFENDER,
                  created: '2026-06-04T13:34:00.000Z',
                },
                {
                  id: 'requested_id',
                  defendantId: 'defendant_id',
                  eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
                  userRole: UserRole.DEFENDER,
                  created: '2026-06-09T09:00:00.000Z',
                },
              ],
            },
          }),
          defendant({
            verdict: { ...verdict, appealDate: '2026-06-04T13:34:00.000Z' },
          }),
          user,
          true,
        ),
      ).toEqual([])
    })

    it('should offer nothing for a defendant this defender does not represent', () => {
      expect(
        getVerdictAppealActions(
          theCase(),
          defendant({ defenderNationalId: '2222222222' }),
          user,
          true,
        ),
      ).toEqual([])
    })
  })

  describe('isConfirmedAppealDefenderOf', () => {
    it('should accept a confirmed appeal defender', () => {
      expect(
        isConfirmedAppealDefenderOf(
          user,
          defendant({
            isAppealDefenderConfirmed: true,
            appealDefenderNationalId: defenderNationalId,
          }),
        ),
      ).toBe(true)
    })

    it('should reject a district-only confirmed defender', () => {
      expect(isConfirmedAppealDefenderOf(user, defendant())).toBe(false)
    })

    it('should reject a waived appeal defender', () => {
      expect(
        isConfirmedAppealDefenderOf(
          user,
          defendant({
            isAppealDefenderConfirmed: true,
            isAppealDefenderWaived: true,
            appealDefenderNationalId: defenderNationalId,
          }),
        ),
      ).toBe(false)
    })
  })

  describe('canDefenderFileVerdictStatementOf', () => {
    const appealDefendant = defendant({
      isAppealDefenderConfirmed: true,
      appealDefenderNationalId: defenderNationalId,
    })
    const openDeadline = new Date()
    openDeadline.setDate(openDeadline.getDate() + 14)
    const openAppealCase = theCase({
      verdictAppealCase: {
        id: 'appeal_case_id',
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [
          {
            id: 'deadline_id',
            defendantId: 'defendant_id',
            deadline: openDeadline.toISOString(),
            isExpired: false,
          },
        ],
      },
    })

    it('should allow an appeal-confirmed defender with an open deadline', () => {
      expect(
        canDefenderFileVerdictStatementOf(
          openAppealCase,
          appealDefendant,
          user,
        ),
      ).toBe(true)
    })

    it('should refuse once the party has already filed', () => {
      expect(
        canDefenderFileVerdictStatementOf(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.RECEIVED,
              statementDeadlines: [
                {
                  id: 'deadline_id',
                  defendantId: 'defendant_id',
                  deadline: openDeadline.toISOString(),
                  isExpired: false,
                },
              ],
              appealEventLogs: [
                {
                  id: 'event_id',
                  created: '2026-09-10T12:00:00.000Z',
                  eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                  defendantId: 'defendant_id',
                },
              ],
            },
          }),
          appealDefendant,
          user,
        ),
      ).toBe(false)
    })

    it('should refuse a district-only confirmed defender', () => {
      expect(
        canDefenderFileVerdictStatementOf(openAppealCase, defendant(), user),
      ).toBe(false)
    })

    it('should allow filing after the statement deadline has expired', () => {
      expect(
        canDefenderFileVerdictStatementOf(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.RECEIVED,
              statementDeadlines: [
                {
                  id: 'deadline_id',
                  defendantId: 'defendant_id',
                  deadline: openDeadline.toISOString(),
                  isExpired: true,
                },
              ],
            },
          }),
          appealDefendant,
          user,
        ),
      ).toBe(true)
    })

    it('should refuse a completed appeal', () => {
      expect(
        canDefenderFileVerdictStatementOf(
          theCase({
            verdictAppealCase: {
              id: 'appeal_case_id',
              appealState: AppealCaseState.COMPLETED,
              statementDeadlines: [
                {
                  id: 'deadline_id',
                  defendantId: 'defendant_id',
                  deadline: openDeadline.toISOString(),
                  isExpired: false,
                },
              ],
            },
          }),
          appealDefendant,
          user,
        ),
      ).toBe(false)
    })
  })

  describe('getAppealSpokespersonCivilClaimants', () => {
    it('returns the claimants the court of appeals confirmed this user for', () => {
      const appealClaimant = {
        id: 'appeal_claimant',
        isAppealSpokespersonConfirmed: true,
        appealSpokespersonNationalId: defenderNationalId,
      }

      expect(
        getAppealSpokespersonCivilClaimants(
          theCase({
            type: CaseType.INDICTMENT,
            civilClaimants: [
              appealClaimant,
              {
                id: 'district_claimant',
                hasSpokesperson: true,
                isSpokespersonConfirmed: true,
                spokespersonNationalId: defenderNationalId,
              },
              {
                id: 'removed_claimant',
                hasAppealSpokesperson: false,
                isAppealSpokespersonConfirmed: true,
                appealSpokespersonNationalId: defenderNationalId,
              },
              {
                id: 'other_lawyer_claimant',
                isAppealSpokespersonConfirmed: true,
                appealSpokespersonNationalId: '2222222222',
              },
            ],
          }),
          user,
        ).map((civilClaimant) => civilClaimant.id),
      ).toEqual(['appeal_claimant'])
    })
  })

  describe('canSpokespersonFileVerdictStatementOf', () => {
    const civilClaimant = { id: 'claimant_id' }
    const appealCase = (
      overrides: Partial<NonNullable<WorkingCase['verdictAppealCase']>> = {},
    ) =>
      theCase({
        verdictAppealCase: {
          id: 'appeal_case_id',
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            {
              id: 'deadline_id',
              civilClaimantId: 'claimant_id',
              deadline: '2026-09-14T00:00:00.000Z',
              isExpired: false,
            },
          ],
          ...overrides,
        },
      })

    it('should allow filing while the claimant has a deadline', () => {
      expect(
        canSpokespersonFileVerdictStatementOf(appealCase(), civilClaimant),
      ).toBe(true)
    })

    it('should allow filing after the deadline has expired', () => {
      expect(
        canSpokespersonFileVerdictStatementOf(
          appealCase({
            statementDeadlines: [
              {
                id: 'deadline_id',
                civilClaimantId: 'claimant_id',
                deadline: '2026-09-14T00:00:00.000Z',
                isExpired: true,
              },
            ],
          }),
          civilClaimant,
        ),
      ).toBe(true)
    })

    it('should refuse without a deadline for this claimant', () => {
      expect(
        canSpokespersonFileVerdictStatementOf(
          appealCase({ statementDeadlines: [] }),
          civilClaimant,
        ),
      ).toBe(false)
    })

    it('should refuse once the claimant has filed', () => {
      expect(
        canSpokespersonFileVerdictStatementOf(
          appealCase({
            appealEventLogs: [
              {
                id: 'event_id',
                created: '2026-09-10T12:00:00.000Z',
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                civilClaimantId: 'claimant_id',
              },
            ],
          }),
          civilClaimant,
        ),
      ).toBe(false)
    })

    it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
      'should refuse once the appeal is %s',
      (appealState) => {
        expect(
          canSpokespersonFileVerdictStatementOf(
            appealCase({ appealState }),
            civilClaimant,
          ),
        ).toBe(false)
      },
    )
  })
})
