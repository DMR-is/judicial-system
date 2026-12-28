import { AppealCaseState } from './appealCase'
import { InstitutionType } from './institution'
import type { InstitutionUser } from './user'
import { UserRole } from './user'
import {
  canProsecutorAddVerdictAppealAdditionalFiles,
  canSendVerdictAppealCaseFiles,
} from './verdictAppealCaseFiles'

const staff = {
  role: UserRole.PUBLIC_PROSECUTOR_STAFF,
  institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
} as InstitutionUser

const publicProsecutor = {
  role: UserRole.PROSECUTOR,
  institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
} as InstitutionUser

const districtProsecutor = {
  role: UserRole.PROSECUTOR,
  institution: { type: InstitutionType.DISTRICT_PROSECUTORS_OFFICE },
} as InstitutionUser

const defender = {
  role: UserRole.DEFENDER,
} as InstitutionUser

const courtOfAppealsJudge = {
  role: UserRole.COURT_OF_APPEALS_JUDGE,
  institution: { type: InstitutionType.COURT_OF_APPEALS },
} as InstitutionUser

const sentSummons = { sentToCourtOfAppealsDate: new Date() }
const unsentSummons = { sentToCourtOfAppealsDate: null }

describe('canSendVerdictAppealCaseFiles', () => {
  it.each([
    AppealCaseState.APPEALED,
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
  ])('is true for staff while the appeal is %s', (appealState) => {
    expect(
      canSendVerdictAppealCaseFiles(staff, {
        appealState,
        appealSummonses: [unsentSummons, sentSummons],
      }),
    ).toBe(true)
  })

  it.each([
    ['has no appeal summons', []],
    ['has no list of appeal summonses', undefined],
    ['has a null list of appeal summonses', null],
    ['only has appeal summonses that have not been sent', [unsentSummons, {}]],
  ])('is false while the appeal %s', (_, appealSummonses) => {
    expect(
      canSendVerdictAppealCaseFiles(staff, {
        appealState: AppealCaseState.RECEIVED,
        appealSummonses,
      }),
    ).toBe(false)
  })

  it('reads a sent date that arrives as text', () => {
    expect(
      canSendVerdictAppealCaseFiles(staff, {
        appealState: AppealCaseState.RECEIVED,
        appealSummonses: [
          { sentToCourtOfAppealsDate: '2026-06-01T10:00:00.000Z' },
        ],
      }),
    ).toBe(true)
  })

  it('is false when there is no verdict appeal', () => {
    expect(canSendVerdictAppealCaseFiles(staff, undefined)).toBe(false)
    expect(canSendVerdictAppealCaseFiles(staff, null)).toBe(false)
  })

  it.each([AppealCaseState.WITHDRAWN, AppealCaseState.COMPLETED])(
    'is false once the appeal is %s',
    (appealState) => {
      expect(
        canSendVerdictAppealCaseFiles(staff, {
          appealState,
          appealSummonses: [sentSummons],
        }),
      ).toBe(false)
    },
  )

  it.each([
    ['a prosecutor at the public prosecution office', publicProsecutor],
    ['a district prosecutor', districtProsecutor],
    ['a defender', defender],
    ['a court of appeals user', courtOfAppealsJudge],
    ['no user', undefined],
  ])('is false for %s', (_, user) => {
    expect(
      canSendVerdictAppealCaseFiles(user, {
        appealState: AppealCaseState.RECEIVED,
        appealSummonses: [sentSummons],
      }),
    ).toBe(false)
  })
})

describe('canProsecutorAddVerdictAppealAdditionalFiles', () => {
  const appealProsecutor = { id: 'appeal-prosecutor-id' }
  const registered = {
    appealState: AppealCaseState.RECEIVED,
    appealCaseNumber: '555/2026',
  }

  it('lets the appeal prosecutor add files once the court of appeals has registered its case number', () => {
    expect(
      canProsecutorAddVerdictAppealAdditionalFiles(
        appealProsecutor,
        appealProsecutor.id,
        registered,
      ),
    ).toBe(true)
  })

  it.each([
    ['another user', { id: 'someone-else' }, appealProsecutor.id, registered],
    ['no user', undefined, appealProsecutor.id, registered],
    // No user id must not match a case without an appeal prosecutor.
    ['a case without an appeal prosecutor', {}, undefined, registered],
    [
      'a case without a verdict appeal',
      appealProsecutor,
      appealProsecutor.id,
      undefined,
    ],
    [
      'an appeal the court of appeals has not registered',
      appealProsecutor,
      appealProsecutor.id,
      { appealState: AppealCaseState.RECEIVED },
    ],
    [
      'a completed appeal',
      appealProsecutor,
      appealProsecutor.id,
      { ...registered, appealState: AppealCaseState.COMPLETED },
    ],
    [
      'a withdrawn appeal',
      appealProsecutor,
      appealProsecutor.id,
      { ...registered, appealState: AppealCaseState.WITHDRAWN },
    ],
  ])('refuses %s', (_, user, appealProsecutorId, verdictAppealCase) => {
    expect(
      canProsecutorAddVerdictAppealAdditionalFiles(
        user,
        appealProsecutorId,
        verdictAppealCase,
      ),
    ).toBe(false)
  })
})
