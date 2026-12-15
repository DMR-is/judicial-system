import { render, screen } from '@testing-library/react'

import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import {
  AppealCaseState,
  AppealEventType,
  CaseFileCategory,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  mockCase,
  mockCaseFile,
} from '@judicial/judicial-system-web/src/utils/mocks'
import {
  ApolloProviderWrapper,
  IntlProviderWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import IndictmentCaseFilesList from './IndictmentCaseFilesList'

describe('IndictmentCaseFilesList', () => {
  // The verdict service certificate. A completed case whose defendant has a
  // served verdict is the only state in which the row can appear at all.
  const caseWithServedVerdict = {
    ...mockCase(CaseType.INDICTMENT),
    state: CaseState.COMPLETED,
    defendants: [
      {
        id: 'defendant-id',
        name: 'Jón Sigurður Jónsson',
        verdict: {
          serviceDate: '2026-06-01T00:00:00.000Z',
          externalPoliceDocumentId: 'police-document-id',
        },
      },
    ],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any

  const renderForRole = (role: UserRole, workingCase = caseWithServedVerdict) =>
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={
              {
                user: { role, institution: { type: institutionFor(role) } },
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
              } as any
            }
          >
            {/* The sections under test sit inside the block that only
                renders when the case has files of its own, and neither a
                certificate nor an enforcement document is one of them. */}
            <IndictmentCaseFilesList
              workingCase={workingCase}
              forceDisplayAdditionalFiles
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

  const institutionFor = (role: UserRole) =>
    role === UserRole.COURT_OF_APPEALS_JUDGE
      ? InstitutionType.COURT_OF_APPEALS
      : InstitutionType.PUBLIC_PROSECUTORS_OFFICE

  it('offers the verdict service certificate to the public prosecution office', async () => {
    renderForRole(UserRole.PUBLIC_PROSECUTOR_STAFF)

    expect(
      await screen.findByText('Birtingarvottorð Jón Sigurður Jónsson.pdf'),
    ).toBeInTheDocument()
  })

  // This certifies service of the verdict. The only list of theirs that
  // reaches this component is the ruling appeal, a different proceeding, and
  // the backend route admits neither of their roles - so the row was a link
  // that answered 403.
  it('does not offer it to the court of appeals', () => {
    renderForRole(UserRole.COURT_OF_APPEALS_JUDGE)

    expect(
      screen.queryByText('Birtingarvottorð Jón Sigurður Jónsson.pdf'),
    ).not.toBeInTheDocument()
  })

  describe('court of appeals verdict', () => {
    const caseWithBothVerdicts = {
      ...mockCase(CaseType.INDICTMENT),
      state: CaseState.COMPLETED,
      caseFiles: [
        {
          ...mockCaseFile(CaseFileCategory.RULING),
          userGeneratedFilename: 'District Verdict.pdf',
          isKeyAccessible: true,
        },
        {
          ...mockCaseFile(CaseFileCategory.VERDICT_APPEAL_RULING),
          userGeneratedFilename: 'Appeal Verdict.pdf',
          isKeyAccessible: true,
        },
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any

    const renderWithBothVerdicts = (role: UserRole, type: InstitutionType) =>
      render(
        <IntlProviderWrapper>
          <ApolloProviderWrapper>
            <UserContext.Provider
              value={
                {
                  user: { role, institution: { type } },
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                } as any
              }
            >
              <IndictmentCaseFilesList workingCase={caseWithBothVerdicts} />
            </UserContext.Provider>
          </ApolloProviderWrapper>
        </IntlProviderWrapper>,
      )

    it('is shown beside the district verdict', async () => {
      renderWithBothVerdicts(
        UserRole.PROSECUTOR,
        InstitutionType.POLICE_PROSECUTORS_OFFICE,
      )

      expect(
        await screen.findByText('District Verdict.pdf'),
      ).toBeInTheDocument()
      expect(screen.getByText('Appeal Verdict.pdf')).toBeInTheDocument()
    })

    it('is not shown to the court of appeals among the district documents', async () => {
      renderWithBothVerdicts(
        UserRole.COURT_OF_APPEALS_JUDGE,
        InstitutionType.COURT_OF_APPEALS,
      )

      expect(
        await screen.findByText('District Verdict.pdf'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Appeal Verdict.pdf')).not.toBeInTheDocument()
    })
  })

  describe('enforcement documents', () => {
    // The co-defendant did not appeal and was sent on the district court
    // verdict on 10.06; the appellant was sent on the court of appeals verdict
    // on 30.11.
    const caseSentOn = (sent: { appellant: boolean; coDefendant: boolean }) =>
      ({
        ...mockCase(CaseType.INDICTMENT),
        state: CaseState.COMPLETED,
        indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
        verdictAppealCase: {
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
        },
        defendants: [
          {
            id: 'appellant',
            isSentToPrisonAdmin: sent.appellant,
            sentToPrisonAdminDate: sent.appellant
              ? '2026-11-30T12:00:00.000Z'
              : null,
          },
          {
            id: 'co-defendant',
            isSentToPrisonAdmin: sent.coDefendant,
            sentToPrisonAdminDate: sent.coDefendant
              ? '2026-06-10T12:00:00.000Z'
              : null,
          },
        ],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any)

    const renderForOffice = (workingCase: unknown) =>
      renderForRole(UserRole.PUBLIC_PROSECUTOR_STAFF, workingCase)

    it('lists a document for each verdict defendants were sent on, each with its own date', async () => {
      renderForOffice(caseSentOn({ appellant: true, coDefendant: true }))

      expect(
        await screen.findByText('Dómur til fullnustu 10.06.2026.pdf'),
      ).toBeInTheDocument()
      expect(
        screen.getByText('Dómur Landsréttar til fullnustu 30.11.2026.pdf'),
      ).toBeInTheDocument()
    })

    it('lists only the district court document before the appellant is sent', async () => {
      renderForOffice(caseSentOn({ appellant: false, coDefendant: true }))

      expect(
        await screen.findByText('Dómur til fullnustu 10.06.2026.pdf'),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(/Dómur Landsréttar til fullnustu/),
      ).not.toBeInTheDocument()
    })

    // When every defendant appealed, this is the only document there is
    it('lists only the court of appeals document when no one was sent on the district court verdict', async () => {
      renderForOffice(caseSentOn({ appellant: true, coDefendant: false }))

      expect(
        await screen.findByText(
          'Dómur Landsréttar til fullnustu 30.11.2026.pdf',
        ),
      ).toBeInTheDocument()
      expect(screen.queryByText(/^Dómur til fullnustu/)).not.toBeInTheDocument()
    })
  })

  it('should render court records if there are courtRecord case files', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <IndictmentCaseFilesList
            workingCase={{
              ...mockCase(CaseType.INDICTMENT),
              caseFiles: [mockCaseFile(CaseFileCategory.COURT_RECORD)],
            }}
          />
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(await screen.findByTestId('PDFButton')).toBeInTheDocument()
  })

  it('should only show defender-visible case file records', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={{
              user: {
                id: 'defender-user-id',
                role: UserRole.DEFENDER,
                nationalId: '1234567890',
                name: 'Defender',
              },
            }}
          >
            <IndictmentCaseFilesList
              workingCase={{
                ...mockCase(CaseType.INDICTMENT),
                policeCaseNumbers: ['007-2026-1', '007-2026-2', '007-2026-3'],
                defendants: [
                  {
                    id: 'defendant-1',
                    isDefenderChoiceConfirmed: true,
                    defenderNationalId: '1234567890',
                    policeCaseNumbers: ['007-2026-1'],
                  },
                  {
                    id: 'defendant-2',
                    isDefenderChoiceConfirmed: true,
                    defenderNationalId: '0987654321',
                    policeCaseNumbers: ['007-2026-2'],
                  },
                ],
              }}
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(
      await screen.findByText(/Skjalaskrá 007-2026-1\.pdf/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Skjalaskrá 007-2026-3\.pdf/)).toBeInTheDocument()
    expect(
      screen.queryByText(/Skjalaskrá 007-2026-2\.pdf/),
    ).not.toBeInTheDocument()
  })

  it('should only show spokesperson-visible case file records', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={{
              user: {
                id: 'spokesperson-user-id',
                role: UserRole.DEFENDER,
                nationalId: '1234567890',
                name: 'Spokesperson',
              },
            }}
          >
            <IndictmentCaseFilesList
              workingCase={{
                ...mockCase(CaseType.INDICTMENT),
                policeCaseNumbers: ['007-2026-1', '007-2026-2', '007-2026-3'],
                defendants: [
                  {
                    id: 'defendant-1',
                    isDefenderChoiceConfirmed: true,
                    defenderNationalId: '0987654321',
                    policeCaseNumbers: ['007-2026-2'],
                  },
                ],
                civilClaimants: [
                  {
                    id: 'civil-claimant-1',
                    hasSpokesperson: true,
                    isSpokespersonConfirmed: true,
                    caseFilesSharedWithSpokesperson: true,
                    spokespersonNationalId: '1234567890',
                    policeCaseNumbers: ['007-2026-1'],
                  },
                ],
              }}
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(
      await screen.findByText(/Skjalaskrá 007-2026-1\.pdf/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Skjalaskrá 007-2026-3\.pdf/)).toBeInTheDocument()
    expect(
      screen.queryByText(/Skjalaskrá 007-2026-2\.pdf/),
    ).not.toBeInTheDocument()
  })

  it('should show all case file records for spokesperson when civil claimant has no police case numbers', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={{
              user: {
                id: 'spokesperson-user-id',
                role: UserRole.DEFENDER,
                nationalId: '1234567890',
                name: 'Spokesperson',
              },
            }}
          >
            <IndictmentCaseFilesList
              workingCase={{
                ...mockCase(CaseType.INDICTMENT),
                policeCaseNumbers: ['007-2026-1', '007-2026-2'],
                civilClaimants: [
                  {
                    id: 'civil-claimant-1',
                    hasSpokesperson: true,
                    isSpokespersonConfirmed: true,
                    caseFilesSharedWithSpokesperson: true,
                    spokespersonNationalId: '1234567890',
                    policeCaseNumbers: [],
                  },
                ],
              }}
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(
      await screen.findByText(/Skjalaskrá 007-2026-1\.pdf/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Skjalaskrá 007-2026-2\.pdf/)).toBeInTheDocument()
  })

  it('should only show defender-visible subpoenas', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={{
              user: {
                id: 'defender-user-id',
                role: UserRole.DEFENDER,
                nationalId: '1234567890',
                name: 'Defender',
              },
            }}
          >
            <IndictmentCaseFilesList
              workingCase={{
                ...mockCase(CaseType.INDICTMENT),
                defendants: [
                  {
                    id: 'defendant-1',
                    name: 'Defendant One',
                    isDefenderChoiceConfirmed: true,
                    defenderNationalId: '1234567890',
                    subpoenas: [
                      {
                        id: 'subpoena-1',
                        created: '2026-01-15T12:00:00.000Z',
                      },
                    ],
                  },
                  {
                    id: 'defendant-2',
                    name: 'Defendant Two',
                    isDefenderChoiceConfirmed: true,
                    defenderNationalId: '0987654321',
                    subpoenas: [
                      {
                        id: 'subpoena-2',
                        created: '2026-01-16T12:00:00.000Z',
                      },
                    ],
                  },
                ],
              }}
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(
      await screen.findByText(/Fyrirkall Defendant One/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Fyrirkall Defendant Two/),
    ).not.toBeInTheDocument()
  })

  it('should show a defender the subpoenas of their defendants in split cases', async () => {
    render(
      <IntlProviderWrapper>
        <ApolloProviderWrapper>
          <UserContext.Provider
            value={{
              user: {
                id: 'defender-user-id',
                role: UserRole.DEFENDER,
                nationalId: '1234567890',
                name: 'Defender',
              },
            }}
          >
            <IndictmentCaseFilesList
              workingCase={{
                ...mockCase(CaseType.INDICTMENT),
                defendants: [],
                splitCases: [
                  {
                    id: 'split-case-1',
                    defendants: [
                      {
                        id: 'split-defendant-1',
                        name: 'Split Defendant One',
                        isDefenderChoiceConfirmed: true,
                        defenderNationalId: '1234567890',
                        subpoenas: [
                          {
                            id: 'split-subpoena-1',
                            created: '2026-01-17T12:00:00.000Z',
                          },
                        ],
                      },
                      {
                        id: 'split-defendant-2',
                        name: 'Split Defendant Two',
                        isDefenderChoiceConfirmed: true,
                        defenderNationalId: '0987654321',
                        subpoenas: [
                          {
                            id: 'split-subpoena-2',
                            created: '2026-01-18T12:00:00.000Z',
                          },
                        ],
                      },
                    ],
                  },
                ],
              }}
            />
          </UserContext.Provider>
        </ApolloProviderWrapper>
      </IntlProviderWrapper>,
    )

    expect(
      await screen.findByText(/Fyrirkall Split Defendant One/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Fyrirkall Split Defendant Two/),
    ).not.toBeInTheDocument()
  })
})
