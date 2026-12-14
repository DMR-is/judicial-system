import { MockedProvider } from '@apollo/client/testing'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { FileUploadStatus } from '@judicial/island-ui/core'
import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  FeatureContext,
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealCaseType,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  TrackedNotificationType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  mockCase,
  mockUser,
} from '@judicial/judicial-system-web/src/utils/mocks'
import { IntlProviderWrapper } from '@judicial/judicial-system-web/src/utils/testHelpers'

import VerdictAppealAddFiles from './VerdictAppealAddFiles'

const mockReplace = jest.fn()
const mockPush = jest.fn()
const mockHandleUpload = jest.fn()
const mockSendAppealNotification = jest.fn()

jest.mock('../../../../utils/toast', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  },
}))

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '/domur/akaera/afryjunargogn/[id]',
      query: { id: 'case_id' },
      replace: mockReplace,
      push: mockPush,
    }
  },
}))

jest.mock('../../../../utils/hooks/useS3Upload/useS3Upload', () => ({
  ...jest.requireActual('../../../../utils/hooks/useS3Upload/useS3Upload'),
  __esModule: true,
  default: () => ({
    handleUpload: mockHandleUpload,
    handleRemove: jest.fn(),
  }),
}))

jest.mock('../../../../utils/hooks/useCase', () => {
  const actual = jest.requireActual('../../../../utils/hooks/useCase')

  return {
    ...actual,
    __esModule: true,
    default: () => ({
      ...actual.default(),
      sendAppealNotification: mockSendAppealNotification,
    }),
  }
})

jest.mock('../../../../utils/hooks/useFileList', () => ({
  ...jest.requireActual('../../../../utils/hooks/useFileList'),
  __esModule: true,
  default: () => ({ onOpenFile: jest.fn() }),
}))

window.scrollTo = jest.fn()

const overviewUrl = '/domur/akaera/lokid/case_id'

const districtCourt = mockUser(UserRole.DISTRICT_COURT_JUDGE)

const requestedCase = (
  sentAppealSummonses = [
    { id: 'summons_id', sentToCourtOfAppealsDate: new Date().toISOString() },
  ],
): WorkingCase => ({
  ...mockCase(CaseType.INDICTMENT),
  id: 'case_id',
  state: CaseState.COMPLETED,
  indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
  courtCaseNumber: 'S-123/2026',
  caseFiles: [],
  verdictAppealCase: {
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    sentAppealSummonses,
  },
})

const renderPage = (
  theCase: WorkingCase = requestedCase(),
  {
    features = [Feature.INDICTMENT_APPEAL],
    user = districtCourt,
  }: { features?: Feature[]; user?: User } = {},
) =>
  render(
    <MockedProvider mocks={[]} addTypename={false}>
      <FeatureContext.Provider value={{ features, isLoading: false }}>
        <UserContext.Provider value={{ user }}>
          <IntlProviderWrapper>
            <FormContext.Provider
              value={{
                workingCase: theCase,
                setWorkingCase: jest.fn(),
                isLoadingWorkingCase: false,
                caseNotFound: false,
                isCaseUpToDate: true,
                refreshCase: jest.fn(),
                getCase: jest.fn(),
                isCreating: false,
              }}
            >
              <VerdictAppealAddFiles />
              {/* Modals portal into this container, normally supplied by PageLayout */}
              <div id="modal" />
            </FormContext.Provider>
          </IntlProviderWrapper>
        </UserContext.Provider>
      </FeatureContext.Provider>
    </MockedProvider>,
  )

const choosePdf = async (container: HTMLElement, name = 'gogn.pdf') => {
  const input = container.querySelector(
    'input[name="verdictAppealDistrictCourtCaseFiles"]',
  )

  if (!(input instanceof HTMLInputElement)) {
    throw new Error('No upload input')
  }

  await userEvent.upload(
    input,
    new File(['%PDF'], name, { type: 'application/pdf' }),
  )
}

describe('VerdictAppealAddFiles', () => {
  beforeEach(() => {
    mockReplace.mockReset()
    mockPush.mockReset()
    mockHandleUpload.mockReset()
    mockSendAppealNotification.mockReset()
    mockSendAppealNotification.mockResolvedValue(true)
  })

  it('uploads the files, tells the public prosecution office and confirms', async () => {
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await userEvent.click(screen.getByTestId('continueButton'))

    expect(await screen.findByText('Gögn hafa verið send')).toBeInTheDocument()
    expect(mockSendAppealNotification).toHaveBeenCalledTimes(1)
    expect(mockSendAppealNotification).toHaveBeenCalledWith(
      'case_id',
      TrackedNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
      'verdict_appeal_id',
    )
  })

  it('takes one submit when the button is clicked twice in a row', async () => {
    let finishUpload: (result: string) => void = () => undefined
    mockHandleUpload.mockImplementation(
      () => new Promise((resolve) => (finishUpload = resolve)),
    )
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)

    // Both clicks land before the page renders the first one's state, as two
    // fast clicks in a browser can.
    const button = screen.getByTestId('continueButton')
    act(() => {
      button.click()
      button.click()
    })

    await act(async () => finishUpload('ALL_SUCCEEDED'))

    await waitFor(() =>
      expect(mockSendAppealNotification).toHaveBeenCalledTimes(1),
    )
    expect(mockHandleUpload).toHaveBeenCalledTimes(1)
  })

  it('tells the office about the files that got in, but does not confirm, when others failed', async () => {
    mockHandleUpload.mockImplementation(async (files, updateFile) => {
      files.forEach((file: { name: string }) =>
        file.name === 'misheppnad.pdf'
          ? updateFile({ ...file, percent: 0, status: FileUploadStatus.error })
          : updateFile(
              { ...file, key: `s3/${file.name}`, percent: 100 },
              `id-${file.name}`,
            ),
      )

      return 'SOME_SUCCEEDED'
    })
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await choosePdf(container, 'misheppnad.pdf')
    await userEvent.click(screen.getByTestId('continueButton'))

    await waitFor(() =>
      expect(screen.getByTestId('continueButton')).toHaveTextContent(
        'Reyna aftur',
      ),
    )
    expect(mockSendAppealNotification).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Gögn hafa verið send')).not.toBeInTheDocument()
  })

  it.each([
    ['the feature is hidden', requestedCase(), [], districtCourt],
    [
      'no summons has been sent',
      requestedCase([]),
      [Feature.INDICTMENT_APPEAL],
      districtCourt,
    ],
    [
      'the user is not of the district court',
      requestedCase(),
      [Feature.INDICTMENT_APPEAL],
      mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF),
    ],
  ])(
    'sends the user back to the completed case when %s',
    async (_name, theCase, features, user) => {
      renderPage(theCase, { features, user })

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(overviewUrl))
      expect(
        screen.queryByRole('heading', { name: 'Áfrýjunarferli' }),
      ).not.toBeInTheDocument()
    },
  )
})
