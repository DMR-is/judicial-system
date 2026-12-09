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
  InstitutionType,
  UserRole,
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

  // Who sees the ágrip and the button is covered in the logic spec; what is
  // left here is that the row and the button reach the page.
  describe('the ágrip', () => {
    const abstract = {
      id: 'abstract_id',
      name: 'agrip.pdf',
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ABSTRACT,
      created: '2026-06-05T13:34:00.000Z',
      isKeyAccessible: true,
    }

    const appealed = (
      caseFiles: WorkingCase['caseFiles'],
      appealState: AppealCaseState = AppealCaseState.RECEIVED,
    ): WorkingCase => ({
      ...theCase(caseFiles),
      id: 'case_id',
      verdictAppealCase: {
        id: 'verdict_appeal_id',
        appealType: AppealCaseType.VERDICT,
        appealState,
      },
    })

    const renderAs = (
      workingCase: WorkingCase,
      user: User,
      features: Feature[] = [Feature.INDICTMENT_APPEAL],
    ) =>
      render(
        <MockedProvider mocks={[]} addTypename={false}>
          <IntlProviderWrapper>
            <FeatureContext.Provider value={{ features, isLoading: false }}>
              <UserContext.Provider value={{ user }}>
                <FormContextWrapper theCase={workingCase}>
                  <VerdictAppealFiles />
                </FormContextWrapper>
              </UserContext.Provider>
            </FeatureContext.Provider>
          </IntlProviderWrapper>
        </MockedProvider>,
      )

    const officeProsecutor = (): User => ({
      ...mockUser(UserRole.PROSECUTOR),
      institution: {
        id: '',
        created: '',
        modified: '',
        name: '',
        active: true,
        type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      },
    })

    beforeEach(() => {
      mockPush.mockClear()
    })

    it('should list the ágrip with its time and that the prosecution sent it in', async () => {
      renderAs(
        appealed([declaration, abstract]),
        mockUser(UserRole.COURT_OF_APPEALS_JUDGE),
      )

      const block = await screen.findByTestId('verdictAppealAbstractFiles')

      expect(within(block).getByText('agrip.pdf')).toBeInTheDocument()
      expect(
        within(block).getByText(/^05\.06\.2026 kl\. \d{2}:\d{2}$/),
      ).toBeInTheDocument()
      expect(within(block).getByText('Ákæruvald sendi inn')).toBeInTheDocument()
      // One party block and the ágrip: both titled.
      expect(within(block).getByText('Ágrip')).toBeInTheDocument()
      expect(screen.getByText('Eigin sakborningur')).toBeInTheDocument()
      // The declaration row above it still shows the date alone.
      expect(screen.getByText('04.06.2026')).toBeInTheDocument()
      expect(screen.getAllByText(/kl\./)).toHaveLength(1)
    })

    it('should not title the ágrip when it is all there is', async () => {
      renderAs(appealed([abstract]), mockUser(UserRole.COURT_OF_APPEALS_JUDGE))

      expect(await screen.findByText('agrip.pdf')).toBeInTheDocument()
      expect(screen.queryByText('Ágrip')).not.toBeInTheDocument()
    })

    it('should offer staff the button and lead to the upload screen', async () => {
      renderAs(appealed([]), mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF))

      await userEvent.click(
        await screen.findByRole('button', { name: 'Bæta við gögnum' }),
      )

      expect(mockPush).toHaveBeenCalledWith(
        '/rikissaksoknari/akaera/afryjunargogn/case_id',
      )
    })

    it('should hide the button while the feature is hidden', () => {
      renderAs(appealed([]), mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF), [])

      expect(
        screen.queryByRole('button', { name: 'Bæta við gögnum' }),
      ).not.toBeInTheDocument()
    })

    it.each([
      ['the court of appeals', mockUser(UserRole.COURT_OF_APPEALS_JUDGE)],
      ['a prosecutor of the public prosecution office', officeProsecutor()],
    ])('should hide the button from %s', async (_name, user) => {
      renderAs(appealed([declaration]), user)

      expect(await screen.findByText('yfirlysing.pdf')).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Bæta við gögnum' }),
      ).not.toBeInTheDocument()
    })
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
