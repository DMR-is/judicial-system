import {
  courtOfAppealsRoles,
  districtCourtRoles,
  Feature,
  InstitutionType,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { AppealCase } from '../appeal-case'
import { FeatureService } from '../feature/feature.service'
import { AppealSummons } from './models/appealSummons.model'
import { AppealCaseAppealSummonsResolver } from './appealSummons.resolver'

describe('AppealCaseAppealSummonsResolver', () => {
  const resolver = (hidden: Feature[]) =>
    new AppealCaseAppealSummonsResolver({
      isHidden: (feature: Feature) => hidden.includes(feature),
    } as FeatureService)

  const shown = resolver([])
  const hidden = resolver([Feature.INDICTMENT_APPEAL])

  const user = (role: UserRole, type?: InstitutionType) =>
    ({ role, institution: type ? { type } : undefined } as User)

  const sentAppealSummonses = [
    { id: 'summons-1' },
    { id: 'summons-2' },
  ] as AppealSummons[]
  const appealCase = { sentAppealSummonses } as AppealCase

  const recipients: [UserRole, InstitutionType][] = [
    ...districtCourtRoles.map((role): [UserRole, InstitutionType] => [
      role,
      InstitutionType.DISTRICT_COURT,
    ]),
    ...courtOfAppealsRoles.map((role): [UserRole, InstitutionType] => [
      role,
      InstitutionType.COURT_OF_APPEALS,
    ]),
  ]

  describe('sentAppealSummonses', () => {
    it.each(recipients)('gives %s at %s the sent summonses', (role, type) => {
      expect(shown.sentAppealSummonses(appealCase, user(role, type))).toBe(
        sentAppealSummonses,
      )
    })

    it.each(recipients)(
      'gives %s at %s nothing while the appeal feature is hidden',
      (role, type) => {
        expect(
          hidden.sentAppealSummonses(appealCase, user(role, type)),
        ).toEqual([])
      },
    )

    it.each<[UserRole, InstitutionType | undefined]>([
      [UserRole.DEFENDER, undefined],
      [
        UserRole.PUBLIC_PROSECUTOR_STAFF,
        InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      ],
      [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
      [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON_ADMIN],
      [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.COURT_OF_APPEALS],
    ])('gives %s at %s nothing', (role, type) => {
      expect(shown.sentAppealSummonses(appealCase, user(role, type))).toEqual(
        [],
      )
    })

    it('gives an empty list when the appeal has no sent summons', () => {
      expect(
        shown.sentAppealSummonses(
          {} as AppealCase,
          user(UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT),
        ),
      ).toEqual([])
    })
  })
})
