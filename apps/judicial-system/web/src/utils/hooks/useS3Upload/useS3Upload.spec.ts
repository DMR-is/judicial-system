import type { FC, PropsWithChildren } from 'react'
import { createElement } from 'react'
import { MockedProvider } from '@apollo/client/testing'
import { act, renderHook } from '@testing-library/react'

import { FileUploadStatus } from '@judicial/island-ui/core'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import { DeleteFileDocument } from './deleteFile.generated'
import type { TUploadFile } from './useS3Upload'
import useS3Upload, { useUploadFiles } from './useS3Upload'

jest.mock('@judicial/judicial-system-web/src/utils/toast', () => ({
  toast: { error: jest.fn() },
}))

describe('useUploadFiles', () => {
  const caseFiles = [{ id: 'case-file', name: 'krafa.pdf' }]

  it('uploads only the files the case does not have yet and tracks their progress', async () => {
    const { result } = renderHook(() => useUploadFiles(caseFiles))

    act(() => {
      result.current.addUploadFiles([
        new File(['a'], 'greinargerd.pdf', { type: 'application/pdf' }),
      ])
    })

    let handedFiles: TUploadFile[] = []
    const fakeUpload = async (
      files: TUploadFile[],
      updateFile: (file: TUploadFile, newId?: string) => void,
    ) => {
      handedFiles = files
      files.forEach((file) =>
        updateFile(
          { ...file, percent: 100, status: FileUploadStatus.done },
          'stored-file',
        ),
      )

      return 'SOME_SUCCEEDED' as const
    }

    let uploadResult: string | undefined
    await act(async () => {
      uploadResult = await result.current.uploadPendingFiles(fakeUpload)
    })

    expect(handedFiles.map((file) => file.name)).toEqual(['greinargerd.pdf'])
    expect(uploadResult).toBe('SOME_SUCCEEDED')
    expect(
      result.current.uploadFiles.map(({ id, name, percent, status }) => ({
        id,
        name,
        percent,
        status,
      })),
    ).toEqual([
      {
        id: 'stored-file',
        name: 'greinargerd.pdf',
        percent: 100,
        status: FileUploadStatus.done,
      },
      {
        id: 'case-file',
        name: 'krafa.pdf',
        percent: 100,
        status: FileUploadStatus.done,
      },
    ])
  })
})

describe('useS3Upload - handleRemove', () => {
  it('deletes a file once when it is removed again before the delete finishes', async () => {
    // The server answers one delete only; a second request for the same file
    // fails, as it does for a file that is already gone.
    const mocks = [
      {
        request: {
          query: DeleteFileDocument,
          variables: { input: { caseId: 'case-1', id: 'file-1' } },
        },
        result: { data: { deleteFile: { success: true } } },
        delay: 10,
      },
    ]
    const Wrapper: FC<PropsWithChildren> = ({ children }) =>
      createElement(MockedProvider, { mocks, addTypename: false }, children)
    const { result } = renderHook(() => useS3Upload('case-1'), {
      wrapper: Wrapper,
    })
    const file = { id: 'file-1', name: 'krafa.pdf' }
    const removeFromList = jest.fn()

    await act(async () => {
      await Promise.all([
        result.current.handleRemove(file, removeFromList),
        result.current.handleRemove(file, removeFromList),
      ])
    })

    expect(removeFromList).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })
})
