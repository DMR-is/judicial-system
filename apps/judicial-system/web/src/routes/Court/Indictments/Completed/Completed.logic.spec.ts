import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  AppealSummons,
  CaseFile,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealCaseType,
  CaseFileCategory,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockUser } from '@judicial/judicial-system-web/src/utils/mocks'

import { showsVerdictAppealFilesRequestBanner } from './Completed.logic'

describe('showsVerdictAppealFilesRequestBanner', () => {
  const daysAgo = (days: number): string =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

  const summons = (sentDaysAgo: number): AppealSummons => ({
    id: `summons_${sentDaysAgo}`,
    sentToCourtOfAppealsDate: daysAgo(sentDaysAgo),
  })

  const upload = (createdDaysAgo: number): CaseFile => ({
    id: `file_${createdDaysAgo}`,
    category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
    created: daysAgo(createdDaysAgo),
  })

  const theCase = (
    sentAppealSummonses: AppealSummons[],
    caseFiles: CaseFile[] = [],
    appealState = AppealCaseState.RECEIVED,
  ): WorkingCase =>
    ({
      caseFiles,
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState,
        sentAppealSummonses,
      },
    } as WorkingCase)

  const districtCourt = mockUser(UserRole.DISTRICT_COURT_JUDGE)
  const features = [Feature.INDICTMENT_APPEAL]

  it.each([
    ['no summons has been sent', theCase([]), features, false],
    [
      'a summons was sent and nothing uploaded',
      theCase([summons(3)]),
      features,
      true,
    ],
    [
      'files were uploaded after the summons',
      theCase([summons(3)], [upload(2)]),
      features,
      false,
    ],
    [
      'another summons was sent after the upload',
      theCase([summons(3), summons(1)], [upload(2)]),
      features,
      true,
    ],
    [
      'the appeal was withdrawn',
      theCase([summons(3)], [], AppealCaseState.WITHDRAWN),
      features,
      false,
    ],
    [
      'the appeal is completed',
      theCase([summons(3)], [], AppealCaseState.COMPLETED),
      features,
      false,
    ],
    ['the feature is hidden', theCase([summons(3)]), [], false],
  ])('when %s', (_name, workingCase, enabled, shown) => {
    expect(
      showsVerdictAppealFilesRequestBanner(workingCase, districtCourt, enabled),
    ).toBe(shown)
  })
})
