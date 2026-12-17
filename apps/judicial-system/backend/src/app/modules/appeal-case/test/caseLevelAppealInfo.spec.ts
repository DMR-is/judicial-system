import each from 'jest-each'
import { v4 as uuid } from 'uuid'

import {
  AppealCaseState,
  AppealDecisionPartyRole,
  CaseAppealDecision,
  CaseIndictmentRulingDecision,
  CaseType,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { AppealCase, Case } from '../../repository'
import {
  getIndictmentCaseLevelAppealInfo,
  getRequestCaseLevelAppealInfo,
} from '../appealCase.helpers'

describe('getRequestCaseLevelAppealInfo', () => {
  const defendantId1 = uuid()
  const defendantId2 = uuid()
  const defenderNationalId1 = '1111111111'
  const defenderNationalId2 = '2222222222'
  it('returns empty appeal info when no ruling date is provided', () => {
    const theCase = { type: CaseType.CUSTODY } as Case

    expect(getRequestCaseLevelAppealInfo(theCase)).toEqual({})
  })

  it('returns canBeAppealed when prosecutor and defender postponed their decisions', () => {
    const theCase = {
      type: CaseType.CUSTODY,
      defendants: [{ id: defendantId1 }],
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
      appealDecisions: [
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.POSTPONE,
        },
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.POSTPONE,
        },
      ],
    } as unknown as Case

    const info = getRequestCaseLevelAppealInfo(theCase)

    expect(info).toEqual({
      hasBeenAppealed: false,
      canBeAppealed: true,
      canDefenderAppeal: true,
      canProsecutorAppeal: true,
      appealDeadline: new Date('2022-06-18T19:50:08.033Z'),
      isAppealDeadlineExpired: true,
    })
  })

  it('returns hasBeenAppealed when an appeal exists and the case was not accepted in court', () => {
    const theCase = {
      type: CaseType.CUSTODY,
      defendants: [{ id: defendantId1 }],
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
      appealDecisions: [
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.NOT_APPLICABLE,
        },
      ],
      appealCase: { appealState: AppealCaseState.APPEALED } as AppealCase,
    } as unknown as Case

    const info = getRequestCaseLevelAppealInfo(theCase)

    expect(info).toEqual({
      hasBeenAppealed: true,
      canBeAppealed: false,
      canDefenderAppeal: false,
      canProsecutorAppeal: false,
      appealDeadline: new Date('2022-06-18T19:50:08.033Z'),
      isAppealDeadlineExpired: true,
    })
  })

  it('treats both parties accepting in court as not appealed even when an appealCase exists', () => {
    const theCase = {
      type: CaseType.CUSTODY,
      defendants: [{ id: defendantId1 }],
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
      appealDecisions: [
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          rulingFileId: null,
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      appealCase: { appealState: AppealCaseState.APPEALED } as AppealCase,
    } as unknown as Case

    const info = getRequestCaseLevelAppealInfo(theCase)

    expect(info).toMatchObject({
      hasBeenAppealed: false,
      canBeAppealed: false,
    })
  })

  each([
    [CaseAppealDecision.POSTPONE, true],
    [CaseAppealDecision.NOT_APPLICABLE, true],
    [CaseAppealDecision.ACCEPT, false],
    [CaseAppealDecision.APPEAL, false],
  ]).it(
    'returns canProsecutorAppeal=%s when prosecutorAppealDecision=%s',
    (decision: CaseAppealDecision, expected: boolean) => {
      const theCase = {
        type: CaseType.CUSTODY,
        defendants: [{ id: defendantId1 }],
        rulingDate: new Date('2022-06-15T19:50:08.033Z'),
        appealDecisions: [
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.PROSECUTOR,
            decision,
          },
        ],
      } as unknown as Case

      const info = getRequestCaseLevelAppealInfo(theCase)

      expect(info.canProsecutorAppeal).toBe(expected)
    },
  )

  each([
    [CaseAppealDecision.POSTPONE, true],
    [CaseAppealDecision.NOT_APPLICABLE, true],
    [CaseAppealDecision.ACCEPT, false],
    [CaseAppealDecision.APPEAL, false],
  ]).it(
    'returns canDefenderAppeal=%s when accusedAppealDecision=%s',
    (decision: CaseAppealDecision, expected: boolean) => {
      const theCase = {
        type: CaseType.CUSTODY,
        defendants: [{ id: defendantId1 }],
        rulingDate: new Date('2022-06-15T19:50:08.033Z'),
        appealDecisions: [
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            decision,
          },
        ],
      } as unknown as Case

      const info = getRequestCaseLevelAppealInfo(theCase)

      expect(info.canDefenderAppeal).toBe(expected)
    },
  )

  describe('with a decision per defendant', () => {
    const rulingDate = new Date('2022-06-15T19:50:08.033Z')
    const defendants = [
      { id: defendantId1, defenderNationalId: defenderNationalId1 },
      { id: defendantId2, defenderNationalId: defenderNationalId2 },
    ]
    const caseWith = (
      decision1: CaseAppealDecision,
      decision2: CaseAppealDecision,
      prosecutorDecision = CaseAppealDecision.ACCEPT,
    ) =>
      ({
        type: CaseType.CUSTODY,
        rulingDate,
        defendants,
        appealDecisions: [
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.PROSECUTOR,
            decision: prosecutorDecision,
          },
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            defendantId: defendantId1,
            decision: decision1,
          },
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            defendantId: defendantId2,
            decision: decision2,
          },
        ],
      } as unknown as Case)
    const defender = (nationalId: string) =>
      ({ role: UserRole.DEFENDER, nationalId } as User)

    it("lets a defender appeal only on their own defendant's decision", () => {
      const theCase = caseWith(
        CaseAppealDecision.ACCEPT,
        CaseAppealDecision.POSTPONE,
      )

      expect(
        getRequestCaseLevelAppealInfo(theCase, defender(defenderNationalId1))
          .canDefenderAppeal,
      ).toBe(false)
      expect(
        getRequestCaseLevelAppealInfo(theCase, defender(defenderNationalId2))
          .canDefenderAppeal,
      ).toBe(true)
    })

    it('reports the defence as able to appeal when any defendant may, for a user outside the defence', () => {
      const theCase = caseWith(
        CaseAppealDecision.ACCEPT,
        CaseAppealDecision.POSTPONE,
      )

      expect(
        getRequestCaseLevelAppealInfo(theCase, {
          role: UserRole.DISTRICT_COURT_JUDGE,
        } as User).canDefenderAppeal,
      ).toBe(true)
      expect(getRequestCaseLevelAppealInfo(theCase).canDefenderAppeal).toBe(
        true,
      )
    })

    it('counts the case as accepted in court only when every defendant accepted', () => {
      const appealCase = { appealState: AppealCaseState.APPEALED } as AppealCase

      expect(
        getRequestCaseLevelAppealInfo({
          ...caseWith(CaseAppealDecision.ACCEPT, CaseAppealDecision.APPEAL),
          appealCase,
        } as Case).hasBeenAppealed,
      ).toBe(true)
      expect(
        getRequestCaseLevelAppealInfo({
          ...caseWith(CaseAppealDecision.ACCEPT, CaseAppealDecision.ACCEPT),
          appealCase,
        } as Case).hasBeenAppealed,
      ).toBe(false)
    })

    it("reads a legacy collective decision as every defendant's", () => {
      const theCase = {
        type: CaseType.CUSTODY,
        rulingDate,
        defendants,
        appealDecisions: [
          {
            rulingFileId: null,
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            decision: CaseAppealDecision.POSTPONE,
          },
        ],
      } as unknown as Case

      expect(
        getRequestCaseLevelAppealInfo(theCase, defender(defenderNationalId2))
          .canDefenderAppeal,
      ).toBe(true)
    })
  })
})

describe('getIndictmentCaseLevelAppealInfo', () => {
  it('returns empty appeal info when ruling decision is not DISMISSAL', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
    } as Case

    expect(getIndictmentCaseLevelAppealInfo(theCase)).toEqual({})
  })

  it('returns empty appeal info when no ruling date', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      indictmentRulingDecision: CaseIndictmentRulingDecision.DISMISSAL,
    } as Case

    expect(getIndictmentCaseLevelAppealInfo(theCase)).toEqual({})
  })

  it('returns canBeAppealed when an indictment dismissal has not been appealed', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      indictmentRulingDecision: CaseIndictmentRulingDecision.DISMISSAL,
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
    } as Case

    expect(getIndictmentCaseLevelAppealInfo(theCase)).toEqual({
      hasBeenAppealed: false,
      canBeAppealed: true,
      canProsecutorAppeal: true,
      canDefenderAppeal: true,
      appealDeadline: new Date('2022-06-18T19:50:08.033Z'),
      isAppealDeadlineExpired: true,
    })
  })

  it('returns hasBeenAppealed when an indictment dismissal has been appealed', () => {
    const theCase = {
      type: CaseType.INDICTMENT,
      indictmentRulingDecision: CaseIndictmentRulingDecision.DISMISSAL,
      rulingDate: new Date('2022-06-15T19:50:08.033Z'),
      appealCase: { appealState: AppealCaseState.APPEALED } as AppealCase,
    } as Case

    expect(getIndictmentCaseLevelAppealInfo(theCase)).toEqual({
      hasBeenAppealed: true,
      canBeAppealed: false,
      canProsecutorAppeal: false,
      canDefenderAppeal: false,
      appealDeadline: new Date('2022-06-18T19:50:08.033Z'),
      isAppealDeadlineExpired: true,
    })
  })

  it('returns isAppealDeadlineExpired=false when the deadline is in the future', () => {
    const rulingDate = new Date()
    rulingDate.setSeconds(rulingDate.getSeconds() + 100)
    const theCase = {
      type: CaseType.INDICTMENT,
      indictmentRulingDecision: CaseIndictmentRulingDecision.DISMISSAL,
      rulingDate,
    } as Case

    expect(
      getIndictmentCaseLevelAppealInfo(theCase).isAppealDeadlineExpired,
    ).toBe(false)
  })
})
