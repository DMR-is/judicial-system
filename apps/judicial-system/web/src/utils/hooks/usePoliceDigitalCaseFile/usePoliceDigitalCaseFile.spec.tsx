import type { FC, PropsWithChildren } from 'react'
import { MockedProvider } from '@apollo/client/testing'
import { act, renderHook, waitFor } from '@testing-library/react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import {
  CaseOrigin,
  CaseState,
  CaseType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockUser } from '@judicial/judicial-system-web/src/utils/mocks'

import { DeletePoliceDigitalCaseFileDocument } from './deletePoliceDigitalCaseFile.generated'
import usePoliceDigitalCaseFile from './index'
import { PoliceDigitalCaseFilesDocument } from './policeDigitalCaseFiles.generated'

const theCase: WorkingCase = {
  id: 'case-1',
  created: '2026-01-01T00:00:00.000Z',
  type: CaseType.INDICTMENT,
  origin: CaseOrigin.LOKE,
  state: CaseState.DRAFT,
}

const digitalCaseFile = (id: string, isNew: boolean) => ({
  __typename: 'PoliceDigitalCaseFile',
  id,
  caseId: 'case-1',
  policeCaseNumber: '000-2026-000001',
  policeDigitalFileId: `digital-${id}`,
  policeExternalVendorId: 'vendor-1',
  name: `Upptaka ${id}`,
  displayDate: null,
  orderWithinChapter: null,
  isDeletable: true,
  isNew,
})

describe('usePoliceDigitalCaseFile', () => {
  it('refreshes the case when the refetch after a delete brings a new file', async () => {
    const filesRequest = {
      query: PoliceDigitalCaseFilesDocument,
      variables: { input: { caseId: 'case-1' } },
    }
    const refreshCase = jest.fn()
    const Wrapper: FC<PropsWithChildren> = ({ children }) => (
      <MockedProvider
        mocks={[
          {
            request: filesRequest,
            result: {
              data: {
                policeDigitalCaseFiles: [
                  digitalCaseFile('file-1', false),
                  digitalCaseFile('file-2', false),
                ],
              },
            },
          },
          {
            request: {
              query: DeletePoliceDigitalCaseFileDocument,
              variables: { input: { caseId: 'case-1', fileId: 'file-1' } },
            },
            result: {
              data: {
                deletePoliceDigitalCaseFile: {
                  __typename: 'DeleteFileResponse',
                  success: true,
                },
              },
            },
          },
          {
            request: filesRequest,
            result: {
              data: {
                policeDigitalCaseFiles: [
                  digitalCaseFile('file-2', false),
                  digitalCaseFile('file-3', true),
                ],
              },
            },
          },
        ]}
      >
        <UserContext.Provider value={{ user: mockUser(UserRole.PROSECUTOR) }}>
          <FormContext.Provider
            value={{
              workingCase: theCase,
              setWorkingCase: jest.fn(),
              isLoadingWorkingCase: false,
              caseNotFound: false,
              isCaseUpToDate: true,
              refreshCase,
              getCase: jest.fn(),
              isCreating: false,
            }}
          >
            {children}
          </FormContext.Provider>
        </UserContext.Provider>
      </MockedProvider>
    )

    const { result } = renderHook(() => usePoliceDigitalCaseFile(), {
      wrapper: Wrapper,
    })

    await waitFor(() => expect(result.current.digitalCaseFiles).toHaveLength(2))
    expect(refreshCase).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.deletePoliceDigitalCaseFile('file-1')
    })

    await waitFor(() => expect(refreshCase).toHaveBeenCalled())
  })
})
