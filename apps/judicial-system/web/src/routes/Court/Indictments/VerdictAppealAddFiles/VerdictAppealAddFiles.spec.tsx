import { MockedProvider } from '@apollo/client/testing'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Feature } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  FeatureContext,
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import {
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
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
const mockHandleUpload = jest.fn()
const mockSendAppealNotification = jest.fn()
const mockToastError = jest.fn()
const mockRefreshCase = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '/domur/akaera/afryjunargogn/[id]',
      query: { id: 'case_id' },
      replace: mockReplace,
      push: jest.fn(),
    }
  },
}))

jest.mock('../../../../utils/toast', () => ({
  toast: {
    error: (message: string) => mockToastError(message),
    success: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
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
  rulingDate: '2026-05-16T10:00:00.000Z',
  caseFiles: [],
  defendants: [{ id: 'defendant_id' }],
  verdictAppealCase: {
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    sentAppealSummonses,
    appealEventLogs: [
      {
        id: 'appeal_event_id',
        eventType: AppealEventType.APPEALED,
        defendantId: 'defendant_id',
        created: '2026-05-20T10:00:00.000Z',
      },
    ],
  },
})

const renderPage = (
  theCase: WorkingCase,
  userRole = UserRole.DISTRICT_COURT_JUDGE,
  features = [Feature.INDICTMENT_APPEAL],
  isLoading = false,
) =>
  render(
    <MockedProvider mocks={[]} addTypename={false}>
      <FeatureContext.Provider value={{ features, isLoading }}>
        <UserContext.Provider value={{ user: mockUser(userRole) }}>
          <IntlProviderWrapper>
            <FormContext.Provider
              value={{
                workingCase: theCase,
                setWorkingCase: jest.fn(),
                isLoadingWorkingCase: isLoading,
                caseNotFound: false,
                isCaseUpToDate: true,
                refreshCase: mockRefreshCase,
                getCase: jest.fn(),
                isCreating: false,
              }}
            >
              <VerdictAppealAddFiles />
              {/* Modals portal into this container, normally supplied by
                  PageLayout */}
              <div id="modal" />
            </FormContext.Provider>
          </IntlProviderWrapper>
        </UserContext.Provider>
      </FeatureContext.Provider>
    </MockedProvider>,
  )

describe('VerdictAppealAddFiles', () => {
  beforeEach(() => {
    mockReplace.mockReset()
    mockHandleUpload.mockReset()
    mockSendAppealNotification.mockReset()
    mockToastError.mockReset()
    mockRefreshCase.mockReset()
    mockSendAppealNotification.mockResolvedValue(true)
  })

  it('sends the files as district court files and tells the public prosecution office', async () => {
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    const { container } = renderPage(requestedCase())

    await screen.findByTestId('continueButton')
    const input = container.querySelector(
      'input[name="verdictAppealDistrictCourtCaseFiles"]',
    )

    if (!(input instanceof HTMLInputElement)) {
      throw new Error('No upload input')
    }

    await userEvent.upload(
      input,
      new File(['%PDF'], 'gogn.pdf', { type: 'application/pdf' }),
    )
    await userEvent.click(screen.getByTestId('continueButton'))

    expect(await screen.findByText('Gögn hafa verið send')).toBeInTheDocument()
    expect(mockHandleUpload.mock.calls[0][0][0].category).toBe(
      CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
    )
    expect(mockSendAppealNotification).toHaveBeenCalledWith(
      'case_id',
      TrackedNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
      'verdict_appeal_id',
    )
  })

  it('tells the public prosecution office again, without uploading again, when telling it failed', async () => {
    mockHandleUpload.mockImplementation(async (files, updateFile) => {
      files.forEach((file: { name: string }) =>
        updateFile(
          { ...file, key: `s3/${file.name}`, percent: 100 },
          `id-${file.name}`,
        ),
      )

      return 'ALL_SUCCEEDED'
    })
    mockSendAppealNotification.mockResolvedValueOnce(false)
    const { container } = renderPage(requestedCase())

    await screen.findByTestId('continueButton')
    const input = container.querySelector(
      'input[name="verdictAppealDistrictCourtCaseFiles"]',
    )

    if (!(input instanceof HTMLInputElement)) {
      throw new Error('No upload input')
    }

    await userEvent.upload(
      input,
      new File(['%PDF'], 'gogn.pdf', { type: 'application/pdf' }),
    )
    await userEvent.click(screen.getByTestId('continueButton'))

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        'Ekki tókst að senda tilkynningu um gögnin',
      ),
    )
    expect(screen.queryByText('Gögn hafa verið send')).not.toBeInTheDocument()
    expect(mockRefreshCase).not.toHaveBeenCalled()
    expect(screen.getByTestId('continueButton')).toHaveTextContent(
      'Reyna aftur',
    )

    await userEvent.click(screen.getByTestId('continueButton'))

    expect(await screen.findByText('Gögn hafa verið send')).toBeInTheDocument()
    expect(mockSendAppealNotification).toHaveBeenCalledTimes(2)
    expect(mockHandleUpload).toHaveBeenCalledTimes(1)
    expect(mockRefreshCase).toHaveBeenCalledTimes(1)
  })

  it('heads the page with the district court case number and the case dates', async () => {
    renderPage(requestedCase())

    expect(await screen.findByText('Mál nr. S-123/2026')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /Máli lokið/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /Dómi áfrýjað/ }),
    ).toBeInTheDocument()
  })

  const withAppealState = (appealState: AppealCaseState): WorkingCase => {
    const theCase = requestedCase()

    return {
      ...theCase,
      verdictAppealCase: { ...theCase.verdictAppealCase, appealState },
    } as WorkingCase
  }

  it.each([
    ['no summons has been sent', () => renderPage(requestedCase([]))],
    [
      'the appeal is completed',
      () => renderPage(withAppealState(AppealCaseState.COMPLETED)),
    ],
    [
      'the appeal is withdrawn',
      () => renderPage(withAppealState(AppealCaseState.WITHDRAWN)),
    ],
    [
      'the user is not of a district court',
      () => renderPage(requestedCase(), UserRole.PUBLIC_PROSECUTOR_STAFF),
    ],
    [
      'the feature is hidden',
      () => renderPage(requestedCase(), UserRole.DISTRICT_COURT_JUDGE, []),
    ],
  ])(
    'sends the user back to the completed case when %s',
    async (_name, renderIt) => {
      renderIt()

      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith('/domur/akaera/lokid/case_id'),
      )
      expect(screen.queryByTestId('continueButton')).not.toBeInTheDocument()
    },
  )

  it('waits, not sends the user back, while the case and features are loading', async () => {
    renderPage(requestedCase(), UserRole.DISTRICT_COURT_JUDGE, [], true)

    await waitFor(() =>
      expect(screen.queryByTestId('continueButton')).not.toBeInTheDocument(),
    )
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
