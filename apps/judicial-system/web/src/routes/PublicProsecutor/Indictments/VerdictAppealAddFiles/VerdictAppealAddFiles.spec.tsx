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
const mockHandleUpload = jest.fn()
const mockSendAppealNotification = jest.fn()

jest.mock('next/router', () => ({
  useRouter() {
    return {
      pathname: '/rikissaksoknari/akaera/afryjunargogn/[id]',
      query: { id: 'case_id' },
      replace: mockReplace,
      push: jest.fn(),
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

// A prosecutor of the public prosecution office, not its staff.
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

const appealedCase: WorkingCase = {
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
    appealState: AppealCaseState.RECEIVED,
    appealCaseNumber: '555/2026',
  },
}

const renderPage = (user: User) =>
  render(
    <MockedProvider mocks={[]} addTypename={false}>
      <FeatureContext.Provider
        value={{ features: [Feature.INDICTMENT_APPEAL], isLoading: false }}
      >
        <UserContext.Provider value={{ user }}>
          <IntlProviderWrapper>
            <FormContext.Provider
              value={{
                workingCase: appealedCase,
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
    mockSendAppealNotification.mockResolvedValue(true)
  })

  it('sends the files as prosecution files and tells the court of appeals and the parties', async () => {
    mockHandleUpload.mockResolvedValue('ALL_SUCCEEDED')
    const { container } = renderPage(mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF))

    await screen.findByTestId('continueButton')
    const input = container.querySelector(
      'input[name="verdictAppealProsecutionCaseFiles"]',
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
      CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    )
    expect(mockSendAppealNotification).toHaveBeenCalledWith(
      'case_id',
      TrackedNotificationType.VERDICT_APPEAL_FILES_SENT,
      'verdict_appeal_id',
    )
  })

  it('names the appeal by its court of appeals number', async () => {
    renderPage(mockUser(UserRole.PUBLIC_PROSECUTOR_STAFF))

    expect(await screen.findByText('Mál nr. 555/2026')).toBeInTheDocument()
    expect(
      screen.getByText(/Dómsuppkvaðning 16\. maí 2026/),
    ).toBeInTheDocument()
  })

  // The prosecution's appeal case files are the office staff's to send, not its
  // prosecutors'.
  it('sends a prosecutor of the public prosecution office back', async () => {
    renderPage(officeProsecutor())

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/rikissaksoknari/akaera/yfirlit/case_id',
      ),
    )
  })
})
