import { act, renderHook } from '@testing-library/react'

import { FileUploadStatus } from '@judicial/island-ui/core'

import type { TUploadFile } from './useS3Upload'
import { useUploadFiles } from './useS3Upload'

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
