import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { FileUploadStatus } from '@judicial/island-ui/core'
import { Feature } from '@judicial/judicial-system/types'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import {
  AppealCaseState,
  CaseType,
  TrackedNotificationType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockCase } from '@judicial/judicial-system-web/src/utils/mocks'
import {
  ApolloProviderWrapper,
  FormContextWrapper,
  IntlProviderWrapper,
  UserContextWrapper,
} from '@judicial/judicial-system-web/src/utils/testHelpers'

import AddFiles from './AddFiles'

const mockPush = jest.fn()
const mockSendNotification = jest.fn()
const mockUploadFiles = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '',
      push: mockPush,
      replace: jest.fn(),
      query: {
        id: 'test_id',
      },
    }
  },
}))

jest.mock('@judicial/judicial-system-web/src/utils/hooks/useCase', () => {
  const actual = jest.requireActual(
    '@judicial/judicial-system-web/src/utils/hooks/useCase',
  )

  return {
    ...actual,
    __esModule: true,
    default: () => ({
      ...actual.default(),
      sendNotification: mockSendNotification,
    }),
  }
})

jest.mock(
  '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload',
  () => {
    const actual = jest.requireActual(
      '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload',
    )

    return {
      ...actual,
      __esModule: true,
      useUploadFiles: () => mockUploadFiles() ?? actual.useUploadFiles(),
    }
  },
)

const advocateNationalId = '1111111111'

const theCase = {
  ...mockCase(CaseType.INDICTMENT),
  verdictAppealCase: {
    id: 'verdict_appeal_id',
    appealState: AppealCaseState.RECEIVED,
  },
  defendants: [
    {
      id: 'defendant_id',
      isAppealDefenderConfirmed: true,
      appealDefenderNationalId: advocateNationalId,
    },
  ],
}

const renderWithRole = (userRole: UserRole, isVerdictAppeal = false) =>
  render(
    <IntlProviderWrapper>
      <ApolloProviderWrapper>
        <FeatureContext.Provider
          value={{ features: [Feature.INDICTMENT_APPEAL], isLoading: false }}
        >
          <UserContextWrapper
            userRole={userRole}
            nationalId={advocateNationalId}
          >
            <FormContextWrapper theCase={theCase}>
              <AddFiles isVerdictAppeal={isVerdictAppeal} />
            </FormContextWrapper>
          </UserContextWrapper>
        </FeatureContext.Provider>
      </ApolloProviderWrapper>
    </IntlProviderWrapper>,
  )

describe('AddFiles', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('should show the Réttarvörslugáttarglugginn note for prosecution users', async () => {
    renderWithRole(UserRole.PROSECUTOR)

    expect(
      await screen.findByText(/Réttarvörslugáttargluggann í LÖKE/),
    ).toBeInTheDocument()
  })

  it('should not show the Réttarvörslugáttarglugginn note for defence users', async () => {
    renderWithRole(UserRole.DEFENDER)

    // The base instruction always renders, confirming the page mounted...
    expect(
      await screen.findByText(/Gögnin verða að hafa lýsandi skráarheiti\./),
    ).toBeInTheDocument()
    // ...but the prosecution-only note must not be present.
    await waitFor(() => {
      expect(
        screen.queryByText(/Réttarvörslugáttargluggann í LÖKE/),
      ).not.toBeInTheDocument()
    })
  })

  describe('once the files have been uploaded', () => {
    const sendFiles = async (isVerdictAppeal: boolean) => {
      mockUploadFiles.mockReturnValue({
        uploadFiles: [
          { id: 'file_id', name: 'skjal.pdf', status: FileUploadStatus.done },
        ],
        allFilesDoneOrError: true,
        someFilesError: false,
        addUploadFiles: jest.fn(),
        removeUploadFile: jest.fn(),
        updateUploadFile: jest.fn(),
        uploadPendingFiles: jest.fn().mockResolvedValue('ALL_SUCCEEDED'),
      })

      renderWithRole(UserRole.DEFENDER, isVerdictAppeal)

      await userEvent.click(await screen.findByTestId('continueButton'))
      await userEvent.click(
        screen.getByRole('button', { name: 'Já, hlaða upp' }),
      )
      await waitFor(() => expect(mockPush).toHaveBeenCalled())
    }

    it('should tell the district court case of the new files', async () => {
      await sendFiles(false)

      expect(mockSendNotification).toHaveBeenCalledWith(
        theCase.id,
        TrackedNotificationType.CASE_FILES_UPDATED,
      )
    })

    // The notification belongs to the case before the district court. A
    // verdict appeal has none to send.
    it('should notify nobody of files added to a verdict appeal', async () => {
      await sendFiles(true)

      expect(mockSendNotification).not.toHaveBeenCalled()
    })
  })
})
