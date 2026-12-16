import {
  AppealCaseState,
  AppealEventType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system/types'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'

import type { CaseFilesListCase } from './IndictmentCaseFilesList.logic'
import {
  getAppealVerdictServiceCertificateFileName,
  getIndictmentPdfDisplayName,
  getSentToPrisonAdminDate,
  getVisibleSubpoenas,
  hasAppealVerdictServiceCertificate,
  shouldHideCaseFilesRecordFromDefender,
  shouldShowPoliceDigitalCaseFilesSection,
  shouldShowUploadedCaseFilesSection,
} from './IndictmentCaseFilesList.logic'

const user = (role: UserRole, type?: InstitutionType): User =>
  ({
    id: 'user-id',
    role,
    ...(type ? { institution: { id: 'institution-id', type } } : {}),
  } as User)

describe('shouldShowUploadedCaseFilesSection', () => {
  it('hides the empty section when display is not forced', () => {
    expect(shouldShowUploadedCaseFilesSection(0, false)).toBe(false)
  })

  it('shows the empty section when display is forced after send to court', () => {
    expect(shouldShowUploadedCaseFilesSection(0, true)).toBe(true)
  })

  it('shows the section when there are uploaded case files', () => {
    expect(shouldShowUploadedCaseFilesSection(1, false)).toBe(true)
  })
})

describe('shouldShowPoliceDigitalCaseFilesSection', () => {
  const files = [{ id: '1' }]

  it.each([
    [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
    [
      UserRole.PROSECUTOR_REPRESENTATIVE,
      InstitutionType.POLICE_PROSECUTORS_OFFICE,
    ],
    [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT],
    [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS],
  ])('shows files for %s at %s', (role, type) => {
    expect(
      shouldShowPoliceDigitalCaseFilesSection(user(role, type), files, false),
    ).toBe(true)
  })

  it('shows the section while files are loading for prosecutors', () => {
    expect(
      shouldShowPoliceDigitalCaseFilesSection(
        user(UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE),
        undefined,
        true,
      ),
    ).toBe(true)
  })

  it.each([
    [UserRole.DEFENDER, undefined],
    [UserRole.PRISON_SYSTEM_STAFF, InstitutionType.PRISON],
    [
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    ],
  ])('hides files for %s', (role, type) => {
    expect(
      shouldShowPoliceDigitalCaseFilesSection(user(role, type), files, false),
    ).toBe(false)
  })

  it('hides the section when there are no files and nothing is loading', () => {
    expect(
      shouldShowPoliceDigitalCaseFilesSection(
        user(UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE),
        [],
        false,
      ),
    ).toBe(false)
  })
})

describe('getVisibleSubpoenas', () => {
  const defenderNationalId = '1234567890'
  const otherNationalId = '0987654321'

  const theCase = {
    id: 'case-id',
    defendants: [
      {
        id: 'own-confirmed',
        isDefenderChoiceConfirmed: true,
        defenderNationalId,
        subpoenas: [{ id: 'subpoena-own-confirmed' }],
      },
      {
        id: 'own-unconfirmed',
        isDefenderChoiceConfirmed: false,
        defenderNationalId,
        subpoenas: [{ id: 'subpoena-own-unconfirmed' }],
      },
      {
        id: 'own-other',
        isDefenderChoiceConfirmed: true,
        defenderNationalId: otherNationalId,
        subpoenas: [{ id: 'subpoena-own-other' }],
      },
    ],
    splitCases: [
      {
        id: 'split-case-id',
        defendants: [
          {
            id: 'split-confirmed',
            isDefenderChoiceConfirmed: true,
            defenderNationalId,
            subpoenas: [{ id: 'subpoena-split-confirmed' }],
          },
          {
            id: 'split-other',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: otherNationalId,
            subpoenas: [{ id: 'subpoena-split-other' }],
          },
        ],
      },
    ],
  } as unknown as CaseFilesListCase

  const subpoenaIds = (user?: User) =>
    getVisibleSubpoenas(theCase, user).map(({ subpoena }) => subpoena.id)

  it('shows every subpoena on the case and its split cases to the court', () => {
    expect(
      subpoenaIds(
        user(UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT),
      ),
    ).toEqual([
      'subpoena-own-confirmed',
      'subpoena-own-unconfirmed',
      'subpoena-own-other',
      'subpoena-split-confirmed',
      'subpoena-split-other',
    ])
  })

  it('shows a defender only the subpoenas of defendants they are confirmed for, in split cases too', () => {
    expect(
      subpoenaIds({
        ...user(UserRole.DEFENDER),
        nationalId: defenderNationalId,
      }),
    ).toEqual(['subpoena-own-confirmed', 'subpoena-split-confirmed'])
  })

  it('attributes every subpoena to the case being viewed', () => {
    expect(
      getVisibleSubpoenas(
        theCase,
        user(UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT),
      ).map(({ caseId }) => caseId),
    ).toEqual(Array(5).fill('case-id'))
  })

  it('shows nothing to a defender without a national id', () => {
    expect(subpoenaIds(user(UserRole.DEFENDER))).toEqual([])
  })
})

describe('shouldHideCaseFilesRecordFromDefender', () => {
  const hiddenCaseId = 'hidden-case-id'
  const otherCaseId = 'other-case-id'
  const splitDescendantId = 'split-descendant-id'
  const hiddenCaseIds = [hiddenCaseId]

  it('hides the case files record from a defender on a listed case', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        hiddenCaseId,
        user(UserRole.DEFENDER),
        undefined,
        hiddenCaseIds,
      ),
    ).toBe(true)
  })

  it('keeps the case files record for a defender on an unlisted case', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        otherCaseId,
        user(UserRole.DEFENDER),
        undefined,
        hiddenCaseIds,
      ),
    ).toBe(false)
  })

  it('keeps the case files record for non-defence users on a listed case', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        hiddenCaseId,
        user(UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE),
        undefined,
        hiddenCaseIds,
      ),
    ).toBe(false)
  })

  it('hides the case files record from a defender when originalAncestorId is listed', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        splitDescendantId,
        user(UserRole.DEFENDER),
        hiddenCaseId,
        hiddenCaseIds,
      ),
    ).toBe(true)
  })

  it('keeps the case files record for a defender when originalAncestorId is unlisted', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        splitDescendantId,
        user(UserRole.DEFENDER),
        otherCaseId,
        hiddenCaseIds,
      ),
    ).toBe(false)
  })

  it('keeps the case files record for non-defence users when originalAncestorId is listed', () => {
    expect(
      shouldHideCaseFilesRecordFromDefender(
        splitDescendantId,
        user(UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE),
        hiddenCaseId,
        hiddenCaseIds,
      ),
    ).toBe(false)
  })
})

describe('getIndictmentPdfDisplayName', () => {
  it('keeps the sent-to-court date for a generated indictment', () => {
    expect(
      getIndictmentPdfDisplayName({
        id: 'case-id',
        caseSentToCourtDate: '2026-10-21T12:00:00.000Z',
        indictmentHash: JSON.stringify({ hash: 'frozen' }),
      } as CaseFilesListCase),
    ).toBe('Ákæra 21.10.2026.pdf')
  })

  it('drops the date after the indictment has been replaced', () => {
    expect(
      getIndictmentPdfDisplayName({
        id: 'case-id',
        caseSentToCourtDate: '2026-10-21T12:00:00.000Z',
        indictmentHash: JSON.stringify({
          hash: 'replaced',
          replaced: true,
        }),
      } as CaseFilesListCase),
    ).toBe('Ákæra.pdf')
  })
})

describe('hasAppealVerdictServiceCertificate', () => {
  const served = {
    id: 'av-1',
    serviceDate: '2026-11-01T00:00:00.000Z',
    externalPoliceDocumentId: 'police-1',
  }

  it('is true when the court of appeals verdict was served through the police', () => {
    expect(
      hasAppealVerdictServiceCertificate({
        id: 'defendant',
        appealVerdicts: [served],
      }),
    ).toBe(true)
  })

  it('is false when the verdict has not been served', () => {
    expect(
      hasAppealVerdictServiceCertificate({
        id: 'defendant',
        appealVerdicts: [{ ...served, serviceDate: null }],
      }),
    ).toBe(false)
  })

  it('is false when the police do not have the verdict', () => {
    expect(
      hasAppealVerdictServiceCertificate({
        id: 'defendant',
        appealVerdicts: [{ ...served, externalPoliceDocumentId: null }],
      }),
    ).toBe(false)
  })

  it('is false without a court of appeals verdict', () => {
    expect(hasAppealVerdictServiceCertificate({ id: 'defendant' })).toBe(false)
  })
})

describe('getAppealVerdictServiceCertificateFileName', () => {
  it('names the certificate after the defendant', () => {
    expect(
      getAppealVerdictServiceCertificateFileName({ name: 'Jón Jónsson' }),
    ).toBe('Birtingarvottorð Landsréttar Jón Jónsson.pdf')
  })

  it('leaves the name out when the defendant has none', () => {
    expect(getAppealVerdictServiceCertificateFileName({})).toBe(
      'Birtingarvottorð Landsréttar.pdf',
    )
  })
})

// Which verdict each defendant counts on is the shared getEnforcedVerdict
// rule, tested in the types lib; this covers the date each document takes.
describe('getSentToPrisonAdminDate', () => {
  // The appellant was sent on the court of appeals verdict on 30.11, after
  // the co-defendant who did not appeal was sent on the district court
  // verdict on 10.06. A second appellant was not sent at all.
  const verdictAppealCase = {
    id: 'verdict-appeal',
    appealState: AppealCaseState.COMPLETED,
    appealEventLogs: [
      {
        id: 'appealed',
        defendantId: 'appellant',
        eventType: AppealEventType.APPEALED,
        created: '2026-05-10T12:00:00.000Z',
      },
    ],
  } as CaseFilesListCase['verdictAppealCase']
  const defendants = [
    {
      id: 'appellant',
      isSentToPrisonAdmin: true,
      sentToPrisonAdminDate: '2026-11-30T12:00:00.000Z',
    },
    {
      id: 'co-defendant',
      isSentToPrisonAdmin: true,
      sentToPrisonAdminDate: '2026-06-10T12:00:00.000Z',
    },
    { id: 'not-sent', isSentToPrisonAdmin: false },
  ] as CaseFilesListCase['defendants']

  it('dates each verdict by the defendants sent on it', () => {
    const workingCase = { defendants, verdictAppealCase }

    expect(getSentToPrisonAdminDate(workingCase, 'DISTRICT_COURT')).toEqual(
      new Date('2026-06-10T12:00:00.000Z'),
    )
    expect(getSentToPrisonAdminDate(workingCase, 'COURT_OF_APPEALS')).toEqual(
      new Date('2026-11-30T12:00:00.000Z'),
    )
  })

  it('takes the newest send among the defendants sent on the verdict', () => {
    expect(
      getSentToPrisonAdminDate(
        {
          defendants: [
            {
              id: 'first',
              isSentToPrisonAdmin: true,
              sentToPrisonAdminDate: '2026-06-10T12:00:00.000Z',
            },
            {
              id: 'second',
              isSentToPrisonAdmin: true,
              sentToPrisonAdminDate: '2026-07-01T12:00:00.000Z',
            },
          ] as CaseFilesListCase['defendants'],
        },
        'DISTRICT_COURT',
      ),
    ).toEqual(new Date('2026-07-01T12:00:00.000Z'))
  })
})
