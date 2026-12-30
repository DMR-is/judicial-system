import { MockedProvider } from '@apollo/client/testing'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealCaseType,
  CaseFileCategory,
  CaseType,
  UserRole,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  mockCase,
  mockUser,
} from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import VerdictAppealFiles from './VerdictAppealFiles'

const mockPush = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      push: mockPush,
      pathname: '',
      query: {},
    }
  },
}))

/**
 * Which files reach the section, and for whom, is covered in
 * VerdictAppealFiles.logic.spec.ts. What is left for the rendered section is
 * that the rows carry the file, its date and who filed it, and that the
 * section stays away when there is nothing to show.
 */
describe('VerdictAppealFiles', () => {
  const defenderNationalId = '1111111111'

  const theCase = (
    caseFiles: WorkingCase['caseFiles'],
    appealDefenderName?: string,
  ): WorkingCase => ({
    ...mockCase(CaseType.INDICTMENT),
    defendants: [
      {
        id: 'own_client_id',
        name: 'Eigin sakborningur',
        isDefenderChoiceConfirmed: true,
        defenderNationalId,
        defenderName: 'Lára Lögmann',
        appealDefenderName,
      },
    ],
    caseFiles,
  })

  const declaration = {
    id: 'declaration_id',
    name: 'yfirlysing.pdf',
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
    defendantId: 'own_client_id',
    created: '2026-06-04T13:34:00.000Z',
    isKeyAccessible: true,
  }

  const renderSection = (
    theCase: WorkingCase,
    userRole: UserRole = UserRole.DEFENDER,
    features: Feature[] = [Feature.INDICTMENT_APPEAL],
  ) =>
    render(
      <MockedProvider mocks={[]} addTypename={false}>
        <IntlProviderWrapper>
          <FeatureContext.Provider value={{ features, isLoading: false }}>
            <UserContextWrapper
              userRole={userRole}
              nationalId={defenderNationalId}
            >
              <FormContextWrapper theCase={theCase}>
                <VerdictAppealFiles />
              </FormContextWrapper>
            </UserContextWrapper>
          </FeatureContext.Provider>
        </IntlProviderWrapper>
      </MockedProvider>,
    )

  it('should render nothing when no declaration has been filed', () => {
    renderSection(theCase([]))

    expect(screen.queryByText('Áfrýjunarferli')).not.toBeInTheDocument()
  })

  it('should render the declaration with its date and who filed it', async () => {
    renderSection(
      theCase([
        {
          id: 'declaration_id',
          name: 'yfirlysing.pdf',
          category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          defendantId: 'own_client_id',
          created: '2026-06-04T13:34:00.000Z',
          isKeyAccessible: true,
        },
      ]),
    )

    expect(await screen.findByText('Áfrýjunarferli')).toBeInTheDocument()
    expect(screen.getByText('yfirlysing.pdf')).toBeInTheDocument()
    // Date only: an appeal registered on a letter has no time of day, so
    // showing one here would make the two paths look inconsistent.
    expect(screen.getByText('04.06.2026')).toBeInTheDocument()
    expect(screen.queryByText(/kl\./)).not.toBeInTheDocument()
    expect(screen.getByText('Verjandi (LL) sendi inn')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Valmynd fyrir yfirlysing.pdf' }),
    ).toBeInTheDocument()
  })

  // When the public prosecution office registered the appeal on a letter, the
  // defender who wrote that letter sent the declaration in, not the defender of
  // record.
  it('should name the defender who appealed when one was recorded', async () => {
    renderSection(theCase([declaration], 'Vaka Dagsdóttir'))

    expect(
      await screen.findByText('Verjandi (VD) sendi inn'),
    ).toBeInTheDocument()
  })

  describe('the appeal summons', () => {
    const appealed = (
      caseFiles: WorkingCase['caseFiles'],
      appealSummonses: NonNullable<
        WorkingCase['verdictAppealCase']
      >['appealSummonses'] = [],
    ): WorkingCase => ({
      ...theCase(caseFiles),
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.APPEALED,
        appealSummonses,
      },
    })

    // The prosecution can appeal without filing a declaration, and the office
    // still has a summons to issue.
    it('should tell the public prosecution office none has been issued, even before any declaration', async () => {
      renderSection(appealed([]), UserRole.PUBLIC_PROSECUTOR_STAFF)

      expect(await screen.findByText('Áfrýjunarferli')).toBeInTheDocument()
      expect(
        screen.getByText('Áfrýjunarstefna hefur ekki verið gefin út'),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Gefa út áfrýjunarstefnu' }),
      ).toBeInTheDocument()
    })

    it('should hide the summons subsection while the feature is off', async () => {
      renderSection(
        appealed([declaration]),
        UserRole.PUBLIC_PROSECUTOR_STAFF,
        [],
      )

      expect(await screen.findByText('yfirlysing.pdf')).toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýjunarstefna hefur ekki verið gefin út'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Gefa út áfrýjunarstefnu' }),
      ).not.toBeInTheDocument()
    })

    it('should list a draft summons above the declarations', async () => {
      renderSection(
        appealed(
          [declaration],
          [
            {
              id: 'summons_id',
              created: '2026-10-07T12:00:00.000Z',
              defendants: [],
            },
          ],
        ),
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      )

      const summons = await screen.findByText('Áfrýjunarstefna 07.10.2026.pdf')

      expect(
        screen.queryByText('Áfrýjunarstefna hefur ekki verið gefin út'),
      ).not.toBeInTheDocument()
      expect(
        screen.getByText('Áfrýjunarstefna', { exact: true }),
      ).toBeInTheDocument()
      expect(
        summons.compareDocumentPosition(screen.getByText('yfirlysing.pdf')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        screen.getByRole('button', {
          name: 'Valmynd fyrir Áfrýjunarstefna 07.10.2026.pdf',
        }),
      ).toBeInTheDocument()
      expect(screen.queryByText(/staðfesti/)).not.toBeInTheDocument()
    })

    it('should say when a summons was confirmed and by whom', async () => {
      renderSection(
        appealed(
          [],
          [
            {
              id: 'summons_id',
              created: '2026-10-07T12:00:00.000Z',
              confirmedDate: '2026-10-08T12:00:00.000Z',
              confirmedBy: { id: 'user_id', name: 'Prosecutor One' },
              defendants: [],
            },
          ],
        ),
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      )

      expect(
        await screen.findByText(/^08\.10\.2026 kl\. \d{2}:\d{2}$/),
      ).toBeInTheDocument()
      expect(screen.getByText('Saksóknari (PO) staðfesti')).toBeInTheDocument()
    })

    it('should say in an info bubble when a summons was sent to the court of appeals', async () => {
      renderSection(
        appealed(
          [],
          [
            {
              id: 'summons_id',
              created: '2026-05-28T12:00:00.000Z',
              sentToCourtOfAppealsDate: '2026-06-01T10:00:00.000Z',
              defendants: [],
            },
          ],
        ),
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      )

      expect(
        await screen.findByText('Áfrýjunarstefna 28.05.2026.pdf'),
      ).toBeInTheDocument()
      expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent(
        'Sent til Landsréttar 01.06.2026',
      )
    })

    it('should list the empty summons line above the declarations', async () => {
      renderSection(appealed([declaration]), UserRole.PUBLIC_PROSECUTOR_STAFF)

      const empty = await screen.findByText(
        'Áfrýjunarstefna hefur ekki verið gefin út',
      )

      expect(
        empty.compareDocumentPosition(screen.getByText('yfirlysing.pdf')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('should not show it to a defender', async () => {
      renderSection(appealed([declaration]))

      expect(await screen.findByText('yfirlysing.pdf')).toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýjunarstefna hefur ekki verið gefin út'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Gefa út áfrýjunarstefnu' }),
      ).not.toBeInTheDocument()
    })

    describe('served on a defendant', () => {
      const certificateName =
        'Birtingarvottorð áfrýjunarstefnu Eigin sakborningur.pdf'
      const served = (): WorkingCase => ({
        ...appealed(
          [declaration],
          [
            {
              id: 'summons_id',
              created: '2026-10-07T12:00:00.000Z',
              services: [
                {
                  id: 'service_id',
                  defendantId: 'own_client_id',
                  serviceStatus: VerdictServiceStatus.IN_PERSON,
                  serviceDate: '2026-10-08T12:00:00.000Z',
                },
              ],
            },
          ],
        ),
        id: 'case_id',
      })

      it('should open the service certificate for the public prosecution office', async () => {
        const open = jest.spyOn(window, 'open').mockReturnValue(null)

        renderSection(served(), UserRole.PUBLIC_PROSECUTOR_STAFF)

        await userEvent.click(await screen.findByText(certificateName))

        expect(open).toHaveBeenCalledWith(
          expect.stringMatching(
            /\/api\/case\/case_id\/appealSummonsServiceCertificate\/summons_id\/service_id$/,
          ),
          '_blank',
        )

        open.mockRestore()
      })

      it('should open the service certificate from the menu', async () => {
        const open = jest.spyOn(window, 'open').mockReturnValue(null)

        renderSection(served(), UserRole.PUBLIC_PROSECUTOR_STAFF)

        await userEvent.click(
          await screen.findByRole('button', {
            name: `Valmynd fyrir ${certificateName}`,
          }),
        )
        await userEvent.click(await screen.findByText('Opna'))

        expect(open).toHaveBeenCalledWith(
          expect.stringMatching(
            /\/api\/case\/case_id\/appealSummonsServiceCertificate\/summons_id\/service_id$/,
          ),
          '_blank',
        )

        open.mockRestore()
      })
    })

    it('should not show it to the court of appeals', async () => {
      renderSection(appealed([declaration]), UserRole.COURT_OF_APPEALS_JUDGE)

      expect(await screen.findByText('yfirlysing.pdf')).toBeInTheDocument()
      expect(
        screen.queryByText('Áfrýjunarstefna hefur ekki verið gefin út'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Gefa út áfrýjunarstefnu' }),
      ).not.toBeInTheDocument()
    })
  })

  // Who sees the prosecution's appeal case files and the button is covered in
  // the logic spec; what is left here is that the row and the button reach the
  // page.
  describe('the prosecution case files', () => {
    const prosecutionCaseFile = {
      id: 'prosecution_case_file_id',
      name: 'gogn.pdf',
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
      created: '2026-06-05T13:34:00.000Z',
      isKeyAccessible: true,
    }

    const appealed = (
      caseFiles: WorkingCase['caseFiles'],
      appealSummonses: NonNullable<
        WorkingCase['verdictAppealCase']
      >['appealSummonses'] = [],
    ): WorkingCase => ({
      ...theCase(caseFiles),
      id: 'case_id',
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        appealSummonses,
      },
    })

    const renderAs = (workingCase: WorkingCase, user: User) =>
      render(
        <MockedProvider mocks={[]} addTypename={false}>
          <IntlProviderWrapper>
            <FeatureContext.Provider
              value={{
                features: [Feature.INDICTMENT_APPEAL],
                isLoading: false,
              }}
            >
              <UserContext.Provider value={{ user }}>
                <FormContextWrapper theCase={workingCase}>
                  <VerdictAppealFiles />
                </FormContextWrapper>
              </UserContext.Provider>
            </FeatureContext.Provider>
          </IntlProviderWrapper>
        </MockedProvider>,
      )

    beforeEach(() => {
      mockPush.mockClear()
    })

    it('should list a prosecution case file with its time and that the prosecution sent it in', async () => {
      renderAs(
        appealed([declaration, prosecutionCaseFile]),
        mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
      )

      const block = await screen.findByTestId(
        'verdictAppealProsecutionCaseFiles',
      )

      expect(within(block).getByText('gogn.pdf')).toBeInTheDocument()
      expect(
        within(block).getByText(/^05\.06\.2026 kl\. \d{2}:\d{2}$/),
      ).toBeInTheDocument()
      expect(within(block).getByText('Ákæruvald sendi inn')).toBeInTheDocument()
      // The declaration row above it still shows the date alone.
      expect(screen.getByText('04.06.2026')).toBeInTheDocument()
      expect(screen.getAllByText(/kl\./)).toHaveLength(1)
    })

    it('should not offer staff the button before an appeal summons is sent to the court of appeals', async () => {
      renderAs(
        appealed([prosecutionCaseFile], [{ id: 'summons_id' }]),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      )

      expect(await screen.findByText('gogn.pdf')).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Bæta við gögnum' }),
      ).not.toBeInTheDocument()
    })

    it('should offer staff the button and lead to the upload screen', async () => {
      renderAs(
        appealed(
          [],
          [
            {
              id: 'summons_id',
              sentToCourtOfAppealsDate: '2026-06-01T10:00:00.000Z',
            },
          ],
        ),
        mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
      )

      await userEvent.click(
        await screen.findByRole('button', { name: 'Bæta við gögnum' }),
      )

      expect(mockPush).toHaveBeenCalledWith(
        '/rikissaksoknari/akaera/afryjunargogn/case_id',
      )
    })
  })

  // Who sees the district court's files is covered in the logic spec. The
  // button is decided in the component, so it is covered here.
  describe("the district court's files", () => {
    const districtCourtFile = {
      id: 'district_court_file_id',
      name: 'thingbok.pdf',
      category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
      created: '2026-06-05T13:34:00.000Z',
      isKeyAccessible: true,
    }

    const requested: WorkingCase = {
      ...theCase([districtCourtFile]),
      id: 'case_id',
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        sentAppealSummonses: [
          {
            id: 'summons_id',
            created: '2026-06-01T12:00:00.000Z',
            sentToCourtOfAppealsDate: '2026-06-02T12:00:00.000Z',
          },
        ],
      },
    }

    beforeEach(() => {
      mockPush.mockClear()
    })

    it.each([UserRole.DISTRICT_COURT_JUDGE, UserRole.PUBLIC_PROSECUTOR_STAFF])(
      'should list the files for %s with their time and that the district court sent them in',
      async (userRole) => {
        renderSection(requested, userRole)

        const block = await screen.findByTestId(
          'verdictAppealDistrictCourtCaseFiles',
        )

        expect(block).toHaveTextContent('thingbok.pdf')
        expect(block).toHaveTextContent(/05\.06\.2026 kl\. \d{2}:\d{2}/)
        expect(block).toHaveTextContent('Héraðsdómur sendi inn')
      },
    )

    it('should offer the district court its own button and lead to its upload screen', async () => {
      renderSection(requested, UserRole.DISTRICT_COURT_JUDGE)

      await userEvent.click(
        await screen.findByRole('button', { name: 'Bæta við gögnum' }),
      )

      expect(mockPush).toHaveBeenCalledWith(
        '/domur/akaera/afryjunargogn/case_id',
      )
    })

    it.each([
      [
        'while the feature is off',
        requested,
        UserRole.DISTRICT_COURT_JUDGE,
        [] as Feature[],
      ],
      [
        'once the appeal is completed',
        {
          ...requested,
          verdictAppealCase: {
            ...requested.verdictAppealCase,
            appealState: AppealCaseState.COMPLETED,
          },
        } as WorkingCase,
        UserRole.DISTRICT_COURT_JUDGE,
        [Feature.INDICTMENT_APPEAL],
      ],
      [
        'to public prosecution office staff',
        requested,
        UserRole.PUBLIC_PROSECUTOR_STAFF,
        [Feature.INDICTMENT_APPEAL],
      ],
    ])(
      'should not offer the button %s',
      async (_name, theCase, userRole, features) => {
        renderSection(theCase, userRole, features)

        await screen.findByTestId('verdictAppealDistrictCourtCaseFiles')

        expect(
          screen.queryByRole('button', { name: 'Bæta við gögnum' }),
        ).not.toBeInTheDocument()
      },
    )
  })

  // Which parties get a letter is covered in the logic spec; what is left here
  // is that the row reaches the page and opens the pdf route rather than a
  // stored file.
  describe('the letter of appointment', () => {
    const confirmed = (caseFiles: WorkingCase['caseFiles']): WorkingCase => {
      const base = theCase(caseFiles, 'Vaka Dagsdóttir')

      return {
        ...base,
        defendants: (base.defendants ?? []).map((defendant) => ({
          ...defendant,
          isAppealDefenderConfirmed: true,
        })),
        verdictAppealCase: {
          id: 'verdict_appeal_id',
          appealType: AppealCaseType.VERDICT,
          appealState: AppealCaseState.APPEALED,
        },
      }
    }

    it('should offer the court of appeals a row per confirmed advocate', async () => {
      renderSection(confirmed([]), UserRole.COURT_OF_APPEALS_JUDGE)

      expect(await screen.findByText('Áfrýjunarferli')).toBeInTheDocument()
      expect(
        screen.getByText('Skipunarbréf Vaka Dagsdóttir.pdf'),
      ).toBeInTheDocument()
      expect(
        screen.getByTestId('appealAppointmentLetterPDFButton'),
      ).toBeInTheDocument()
    })

    // The letter is addressed to the advocate, so the party's own defender
    // finds it in their appeal section - and this is the one place they can.
    it('should offer a defender the letter of their own client', async () => {
      renderSection(confirmed([]))

      expect(await screen.findByText('Áfrýjunarferli')).toBeInTheDocument()
      expect(
        screen.getByText('Skipunarbréf Vaka Dagsdóttir.pdf'),
      ).toBeInTheDocument()
    })

    it("should not offer a defender another defendant's letter", () => {
      const other = confirmed([])

      renderSection({
        ...other,
        defendants: (other.defendants ?? []).map((defendant) => ({
          ...defendant,
          defenderNationalId: '2222222222',
        })),
      })

      expect(screen.queryByText('Áfrýjunarferli')).not.toBeInTheDocument()
    })
  })
})
