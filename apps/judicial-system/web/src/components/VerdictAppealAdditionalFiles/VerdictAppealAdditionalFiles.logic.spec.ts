import {
  DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
  PROSECUTION_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
} from '@judicial/judicial-system/consts'
import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  AppealCaseState,
  CaseFileCategory,
  CaseType,
  InstitutionType,
  type User,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getVerdictAppealAdditionalFileRoleTitle,
  getVerdictAppealAdditionalFiles,
  getVerdictAppealAdditionalFilesRoutes,
  getVerdictAppealAdditionalFilesUpload,
} from './VerdictAppealAdditionalFiles.logic'

const advocateNationalId = '1111111111'
const advocate = {
  id: 'advocate_id',
  role: UserRole.DEFENDER,
  nationalId: advocateNationalId,
} as User
const appealProsecutor = {
  id: 'appeal_prosecutor_id',
  role: UserRole.PROSECUTOR,
  institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
} as User
const features = [Feature.INDICTMENT_APPEAL]

const prosecutionFile = {
  id: 'prosecution_file_id',
  category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE,
}
const defenceFile = {
  id: 'defence_file_id',
  category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_ADDITIONAL_FILE,
  defendantId: 'defendant_id',
}

const theCase = (overrides: Partial<WorkingCase> = {}) =>
  ({
    id: 'case_id',
    type: CaseType.INDICTMENT,
    appealProsecutor: { id: appealProsecutor.id },
    verdictAppealCase: {
      id: 'verdict_appeal_id',
      appealState: AppealCaseState.RECEIVED,
      appealCaseNumber: '555/2026',
    },
    defendants: [
      {
        id: 'defendant_id',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: advocateNationalId,
      },
    ],
    civilClaimants: [
      {
        id: 'civil_claimant_id',
        isAppealSpokespersonConfirmed: true,
        appealSpokespersonNationalId: advocateNationalId,
      },
    ],
    caseFiles: [prosecutionFile, defenceFile],
    ...overrides,
  } as WorkingCase)

describe('getVerdictAppealAdditionalFilesUpload', () => {
  it('gives the appeal prosecutor the prosecution category and no party', () => {
    expect(
      getVerdictAppealAdditionalFilesUpload(
        theCase(),
        appealProsecutor,
        features,
      ),
    ).toEqual({
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE,
      parties: [],
    })
  })

  it('gives a confirmed advocate the defence category and every party they are confirmed for', () => {
    expect(
      getVerdictAppealAdditionalFilesUpload(theCase(), advocate, features),
    ).toEqual({
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_ADDITIONAL_FILE,
      parties: [
        { defendantId: 'defendant_id' },
        { civilClaimantId: 'civil_claimant_id' },
      ],
    })
  })

  it.each<[string, Partial<WorkingCase>, User, Feature[]]>([
    ['the feature is hidden', {}, advocate, []],
    [
      'the appeal is completed',
      {
        verdictAppealCase: {
          id: 'verdict_appeal_id',
          appealState: AppealCaseState.COMPLETED,
          appealCaseNumber: '555/2026',
        },
      } as Partial<WorkingCase>,
      advocate,
      features,
    ],
    [
      'the advocate was replaced or waived on every party',
      {
        defendants: [
          {
            id: 'defendant_id',
            isAppealDefenderConfirmed: true,
            isAppealDefenderWaived: true,
            appealDefenderNationalId: advocateNationalId,
          },
        ],
        civilClaimants: [
          {
            id: 'civil_claimant_id',
            isAppealSpokespersonConfirmed: true,
            appealSpokespersonNationalId: '2222222222',
          },
        ],
      } as Partial<WorkingCase>,
      advocate,
      features,
    ],
    // The office staff send their files another way, and the district
    // prosecutor has no part in the appeal.
    [
      'the prosecution user is not the appeal prosecutor',
      {},
      { ...appealProsecutor, id: 'another_prosecutor_id' } as User,
      features,
    ],
  ])('gives nothing when %s', (_, overrides, user, enabledFeatures) => {
    expect(
      getVerdictAppealAdditionalFilesUpload(
        theCase(overrides),
        user,
        enabledFeatures,
      ),
    ).toBeUndefined()
  })
})

describe('getVerdictAppealAdditionalFiles', () => {
  it.each([
    ['a confirmed appeal advocate', advocate],
    ['a prosecution user', appealProsecutor],
    [
      'the public prosecution office',
      {
        role: UserRole.PUBLIC_PROSECUTOR_STAFF,
        institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
      } as User,
    ],
    [
      'the court of appeals',
      {
        role: UserRole.COURT_OF_APPEALS_JUDGE,
        institution: { type: InstitutionType.COURT_OF_APPEALS },
      } as User,
    ],
  ])('gives %s the files of both sides', (_, user) => {
    expect(
      getVerdictAppealAdditionalFiles(
        theCase({
          caseFiles: [
            prosecutionFile,
            defenceFile,
            { id: 'other', category: CaseFileCategory.PROSECUTOR_CASE_FILE },
          ],
        } as Partial<WorkingCase>),
        user,
      ).map((file) => file.id),
    ).toEqual([prosecutionFile.id, defenceFile.id])
  })

  it('gives nothing to a defence user who cannot open the appeal files', () => {
    expect(
      getVerdictAppealAdditionalFiles(theCase(), {
        ...advocate,
        nationalId: '3333333333',
      } as User),
    ).toEqual([])
  })
})

describe('getVerdictAppealAdditionalFilesRoutes', () => {
  it.each([
    [advocate, DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE],
    [appealProsecutor, PROSECUTION_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE],
  ])('sends each side to its own page', (user, addFiles) => {
    expect(getVerdictAppealAdditionalFilesRoutes(user).addFiles).toBe(addFiles)
  })
})

describe('getVerdictAppealAdditionalFileRoleTitle', () => {
  const civilClaimants = [
    { id: 'lawyer', appealSpokespersonIsLawyer: true },
    { id: 'spokesperson', appealSpokespersonIsLawyer: false },
  ] as WorkingCase['civilClaimants']

  it.each([
    [prosecutionFile, 'Ákæruvald'],
    [defenceFile, 'Verjandi'],
    [{ ...defenceFile, civilClaimantId: 'lawyer' }, 'Lögmaður'],
    [{ ...defenceFile, civilClaimantId: 'spokesperson' }, 'Réttargæslumaður'],
  ])('names who sent the file in', (file, title) => {
    expect(
      getVerdictAppealAdditionalFileRoleTitle({ civilClaimants }, file),
    ).toBe(title)
  })
})
