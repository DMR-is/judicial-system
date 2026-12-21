import { AppealCaseState } from './appealCase'
import { canSendDistrictCourtVerdictAppealCaseFiles } from './districtCourtVerdictAppealCaseFiles'
import { InstitutionType } from './institution'
import type { InstitutionUser } from './user'
import { UserRole } from './user'

const districtCourtJudge = {
  role: UserRole.DISTRICT_COURT_JUDGE,
  institution: { type: InstitutionType.DISTRICT_COURT },
} as InstitutionUser

const publicProsecutorStaff = {
  role: UserRole.PUBLIC_PROSECUTOR_STAFF,
  institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
} as InstitutionUser

const sentSummons = { id: 'summons' }
const openAppeal = {
  appealState: AppealCaseState.RECEIVED,
  sentAppealSummonses: [sentSummons],
}

describe('canSendDistrictCourtVerdictAppealCaseFiles', () => {
  it.each([
    [
      'the district court on an open appeal',
      districtCourtJudge,
      openAppeal,
      true,
    ],
    ['office staff', publicProsecutorStaff, openAppeal, false],
    [
      'the district court without an appeal',
      districtCourtJudge,
      undefined,
      false,
    ],
    [
      'the district court on a withdrawn appeal',
      districtCourtJudge,
      { ...openAppeal, appealState: AppealCaseState.WITHDRAWN },
      false,
    ],
    [
      'the district court on a completed appeal',
      districtCourtJudge,
      { ...openAppeal, appealState: AppealCaseState.COMPLETED },
      false,
    ],
    [
      'the district court before a summons is sent',
      districtCourtJudge,
      { ...openAppeal, sentAppealSummonses: [] },
      false,
    ],
  ])('%s', (_, user, verdictAppealCase, expected) => {
    expect(
      canSendDistrictCourtVerdictAppealCaseFiles(user, verdictAppealCase),
    ).toBe(expected)
  })
})
