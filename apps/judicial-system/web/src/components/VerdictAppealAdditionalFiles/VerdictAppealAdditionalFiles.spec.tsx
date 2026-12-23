import { MockedProvider } from '@apollo/client/testing'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE } from '@judicial/judicial-system/consts'
import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import {
  AppealCaseState,
  CaseFileCategory,
  CaseType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockCase } from '@judicial/judicial-system-web/src/utils/mocks'
import {
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import VerdictAppealAdditionalFiles from './VerdictAppealAdditionalFiles'

const mockPush = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return { push: mockPush, pathname: '', query: {} }
  },
}))

/**
 * Who gets which files, and who may add more, is covered in
 * VerdictAppealAdditionalFiles.logic.spec.ts. What is left for the rendered
 * section is that the rows and the way in reach the page, each on its own,
 * and that the section stays away when it has neither.
 */
describe('VerdictAppealAdditionalFiles', () => {
  const advocateNationalId = '1111111111'

  const theCase = (
    caseFiles: WorkingCase['caseFiles'],
    appealState = AppealCaseState.RECEIVED,
  ): WorkingCase => ({
    ...mockCase(CaseType.INDICTMENT),
    verdictAppealCase: { id: 'verdict_appeal_id', appealState },
    defendants: [
      {
        id: 'defendant_id',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: advocateNationalId,
      },
    ],
    caseFiles,
  })

  const prosecutionFile = {
    id: 'prosecution_file_id',
    name: 'vidbot.pdf',
    userGeneratedFilename: 'Viðbót ákæruvalds',
    category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE,
    created: '2026-06-04T13:34:00.000Z',
    submittedBy: 'Sækjandi Áfrýjunar',
  }

  const renderSection = (theCase: WorkingCase) =>
    render(
      <MockedProvider mocks={[]} addTypename={false}>
        <IntlProviderWrapper>
          <FeatureContext.Provider
            value={{ features: [Feature.INDICTMENT_APPEAL], isLoading: false }}
          >
            <UserContextWrapper
              userRole={UserRole.DEFENDER}
              nationalId={advocateNationalId}
            >
              <FormContextWrapper theCase={theCase}>
                <VerdictAppealAdditionalFiles />
              </FormContextWrapper>
            </UserContextWrapper>
          </FeatureContext.Provider>
        </IntlProviderWrapper>
      </MockedProvider>,
    )

  beforeEach(() => {
    mockPush.mockClear()
  })

  it('should offer a confirmed advocate the way in while nothing has been added', async () => {
    renderSection(theCase([]))

    expect(screen.getByText('Innsend gögn')).toBeInTheDocument()
    expect(
      screen.getByText('Engin viðbótargögn hafa verið send'),
    ).toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('button', { name: 'Bæta við gögnum' }),
    )

    expect(mockPush).toHaveBeenCalledWith(
      `${DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE}/${theCase([]).id}`,
    )
  })

  it('should list the files, and who sent each in, once the appeal takes no more', () => {
    renderSection(theCase([prosecutionFile], AppealCaseState.COMPLETED))

    expect(screen.getByText('Viðbót ákæruvalds')).toBeInTheDocument()
    expect(screen.getByText('Ákæruvald (SÁ) sendi inn')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Bæta við gögnum' }),
    ).not.toBeInTheDocument()
  })

  it('should render nothing with no files and nothing to add', () => {
    renderSection(theCase([], AppealCaseState.COMPLETED))

    expect(screen.queryByText('Innsend gögn')).not.toBeInTheDocument()
  })
})
