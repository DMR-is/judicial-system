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
  CaseFileCategory,
  CaseIndictmentRulingDecision,
  CaseState,
  CaseType,
  InstitutionType,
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
const mockRefreshCase = jest.fn()
const mockToastError = jest.fn()

jest.mock('../../../../utils/toast', () => ({
  toast: {
    error: (message: string) => mockToastError(message),
    success: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  },
}))

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '/rikissaksoknari/akaera/afryjunargogn/[id]',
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

const overviewUrl = '/rikissaksoknari/akaera/yfirlit/case_id'

const staff = mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF)

// A prosecutor of the public prosecution office, not its staff.
const officeProsecutor = (): User => {
  const user = mockUser(UserRole.PROSECUTOR)

  return {
    ...user,
    institution: {
      id: '',
      created: '',
      modified: '',
      name: '',
      active: true,
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  }
}

const appealedCase = ({
  appealCaseNumber,
  appealState = AppealCaseState.RECEIVED,
}: {
  appealCaseNumber?: string
  appealState?: AppealCaseState
} = {}): WorkingCase => ({
  ...mockCase(CaseType.INDICTMENT),
  id: 'case_id',
  state: CaseState.COMPLETED,
  indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
  courtCaseNumber: 'S-123/2026',
  rulingDate: '2026-05-16T10:00:00.000Z',
  caseFiles: [],
  verdictAppealCase: {
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState,
    appealCaseNumber,
  },
})

const renderPage = (
  theCase: WorkingCase = appealedCase({ appealCaseNumber: '555/2026' }),
  {
    features = [Feature.INDICTMENT_APPEAL],
    isLoadingFeatures = false,
    isLoadingWorkingCase = false,
    user = staff,
  }: {
    features?: Feature[]
    isLoadingFeatures?: boolean
    isLoadingWorkingCase?: boolean
    user?: User
  } = {},
) =>
  render(
    <MockedProvider mocks={[]} addTypename={false}>
      <FeatureContext.Provider
        value={{ features, isLoading: isLoadingFeatures }}
      >
        <UserContext.Provider value={{ user }}>
          <IntlProviderWrapper>
            <FormContext.Provider
              value={{
                workingCase: theCase,
                setWorkingCase: jest.fn(),
                isLoadingWorkingCase,
                caseNotFound: false,
                isCaseUpToDate: true,
                refreshCase: mockRefreshCase,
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

const fileInput = (container: HTMLElement): HTMLInputElement => {
  const input = container.querySelector('input[name="verdictAppealAbstract"]')

  if (!(input instanceof HTMLInputElement)) {
    throw new Error('No upload input')
  }

  return input
}

const choosePdf = async (container: HTMLElement, name = 'agrip.pdf') =>
  userEvent.upload(
    fileInput(container),
    new File(['%PDF'], name, { type: 'application/pdf' }),
  )

describe('VerdictAppealAddFiles', () => {
  beforeEach(() => {
    mockReplace.mockReset()
    mockPush.mockReset()
    mockHandleUpload.mockReset()
    mockSendAppealNotification.mockReset()
    mockSendAppealNotification.mockResolvedValue(true)
    mockRefreshCase.mockReset()
    mockToastError.mockReset()
  })

  it('names the appeal by its court of appeals number', async () => {
    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'Áfrýjunarferli', level: 1 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Mál nr. 555/2026')).toBeInTheDocument()
    expect(
      screen.getByText(/Dómsuppkvaðning 16\. maí 2026/),
    ).toBeInTheDocument()
    expect(screen.getByText('Hlaða upp gögnum')).toBeInTheDocument()
    expect(
      screen.getByText('Dragðu gögn hingað til að hlaða upp'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Velja gögn til að hlaða upp' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Tekið er við skjölum með endingu: .pdf'),
    ).toBeInTheDocument()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('names the appeal by the district court number until it has its own', async () => {
    renderPage(appealedCase())

    expect(await screen.findByText('Mál nr. S-123/2026')).toBeInTheDocument()
  })

  it('holds the button until a file is chosen', async () => {
    const { container } = renderPage()

    expect(await screen.findByTestId('continueButton')).toBeDisabled()

    await choosePdf(container)

    expect(screen.getByText('agrip.pdf')).toBeInTheDocument()
    expect(screen.getByTestId('continueButton')).toBeEnabled()
  })

  it('takes only pdf files', async () => {
    const { container } = renderPage()
    const user = userEvent.setup({ applyAccept: false })

    await screen.findByTestId('continueButton')
    await user.upload(
      fileInput(container),
      new File(['text'], 'agrip.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )

    expect(screen.queryByText('agrip.docx')).not.toBeInTheDocument()
    expect(screen.getByTestId('continueButton')).toBeDisabled()
  })

  it('lets a staged file be taken out before sending', async () => {
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await userEvent.click(screen.getByLabelText('Fjarlægja skrá'))

    expect(screen.queryByText('agrip.pdf')).not.toBeInTheDocument()
    expect(screen.getByTestId('continueButton')).toBeDisabled()
  })

  it('uploads the ágrip, tells the court once and confirms', async () => {
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await choosePdf(container, 'fylgiskjal.pdf')
    await userEvent.click(screen.getByTestId('continueButton'))

    expect(mockHandleUpload).toHaveBeenCalledTimes(1)
    const uploaded = mockHandleUpload.mock.calls[0][0]
    expect(uploaded).toHaveLength(2)
    uploaded.forEach((file: Record<string, unknown>) => {
      expect(file.category).toBe(
        CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ABSTRACT,
      )
      expect(file.defendantId).toBeUndefined()
      expect(file.civilClaimantId).toBeUndefined()
    })

    expect(await screen.findByText('Gögn hafa verið send')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Landsréttur og málflytjendur fá tilkynningu um ný gögn í málinu.',
      ),
    ).toBeInTheDocument()
    expect(mockSendAppealNotification).toHaveBeenCalledTimes(1)
    expect(mockSendAppealNotification).toHaveBeenCalledWith(
      'case_id',
      TrackedNotificationType.VERDICT_APPEAL_FILES_SENT,
      'verdict_appeal_id',
    )
    expect(mockRefreshCase).toHaveBeenCalledTimes(1)
  })

  it('leads back to the overview from the confirmation', async () => {
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await userEvent.click(screen.getByTestId('continueButton'))
    // The text button, not the modal's close icon, which shares its label.
    await userEvent.click(await screen.findByText('Loka glugga'))

    expect(mockPush).toHaveBeenCalledWith(overviewUrl)
  })

  it('takes one submit when the button is clicked twice in a row', async () => {
    let finishUpload: (result: string) => void = () => undefined
    mockHandleUpload.mockImplementation(
      () => new Promise((resolve) => (finishUpload = resolve)),
    )
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await choosePdf(container, 'fylgiskjal.pdf')

    // Both clicks land before the page renders the first one's state, as two
    // fast clicks in a browser can.
    const button = screen.getByTestId('continueButton')
    act(() => {
      button.click()
      button.click()
    })

    expect(mockHandleUpload).toHaveBeenCalledTimes(1)

    await act(async () => finishUpload('ALL_SUCCEEDED'))

    await waitFor(() =>
      expect(mockSendAppealNotification).toHaveBeenCalledTimes(1),
    )
    expect(mockHandleUpload).toHaveBeenCalledTimes(1)
  })

  it('tells the court again, without uploading again, when telling it failed', async () => {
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
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await userEvent.click(screen.getByTestId('continueButton'))

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        'Ekki tókst að senda tilkynningu um gögnin',
      ),
    )
    expect(mockToastError).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Gögn hafa verið send')).not.toBeInTheDocument()
    expect(mockRefreshCase).not.toHaveBeenCalled()
    expect(screen.getByTestId('continueButton')).toHaveTextContent(
      'Reyna aftur',
    )
    expect(screen.getByTestId('continueButton')).toBeEnabled()

    await userEvent.click(screen.getByTestId('continueButton'))

    expect(await screen.findByText('Gögn hafa verið send')).toBeInTheDocument()
    expect(mockSendAppealNotification).toHaveBeenCalledTimes(2)
    expect(mockHandleUpload).toHaveBeenCalledTimes(1)
    expect(mockRefreshCase).toHaveBeenCalledTimes(1)
  })

  it('tells the court about the files that got in when others failed', async () => {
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
      expect(mockSendAppealNotification).toHaveBeenCalledWith(
        'case_id',
        TrackedNotificationType.VERDICT_APPEAL_FILES_SENT,
        'verdict_appeal_id',
      ),
    )
    await waitFor(() =>
      expect(screen.getByTestId('continueButton')).toHaveTextContent(
        'Reyna aftur',
      ),
    )
    expect(screen.queryByText('Gögn hafa verið send')).not.toBeInTheDocument()
    expect(mockRefreshCase).not.toHaveBeenCalled()

    // The retry sends only the file that failed.
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    await userEvent.click(screen.getByTestId('continueButton'))

    await waitFor(() => expect(mockHandleUpload).toHaveBeenCalledTimes(2))
    expect(
      mockHandleUpload.mock.calls[1][0].map(
        (file: { name: string }) => file.name,
      ),
    ).toEqual(['misheppnad.pdf'])
  })

  it('tells nobody when no file got in', async () => {
    mockHandleUpload.mockResolvedValue('NONE_SUCCEEDED')
    const { container } = renderPage()

    await screen.findByTestId('continueButton')
    await choosePdf(container)
    await userEvent.click(screen.getByTestId('continueButton'))

    await waitFor(() => expect(mockHandleUpload).toHaveBeenCalledTimes(1))
    expect(mockSendAppealNotification).not.toHaveBeenCalled()
    expect(screen.queryByText('Gögn hafa verið send')).not.toBeInTheDocument()
  })

  it('sends the user back to the overview while the feature is hidden', async () => {
    renderPage(undefined, { features: [] })

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(overviewUrl))
    expect(
      screen.queryByRole('heading', { name: 'Áfrýjunarferli' }),
    ).not.toBeInTheDocument()
  })

  // The ágrip is the office staff's to send, not its prosecutors'.
  it('sends a prosecutor of the public prosecution office back', async () => {
    renderPage(undefined, { user: officeProsecutor() })

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(overviewUrl))
    expect(
      screen.queryByRole('heading', { name: 'Áfrýjunarferli' }),
    ).not.toBeInTheDocument()
  })

  it('sends the user back once the appeal has been withdrawn', async () => {
    renderPage(appealedCase({ appealState: AppealCaseState.WITHDRAWN }))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(overviewUrl))
  })

  it('waits, not redirects, while the case and features are loading', async () => {
    renderPage(appealedCase(), {
      features: [],
      isLoadingFeatures: true,
      isLoadingWorkingCase: true,
    })

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Áfrýjunarferli' }),
      ).not.toBeInTheDocument(),
    )
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
