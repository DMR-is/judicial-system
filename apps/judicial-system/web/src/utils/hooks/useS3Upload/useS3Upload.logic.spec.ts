import { FileUploadStatus } from '@judicial/island-ui/core'

import {
  getPendingUploadFiles,
  resolveUploadFileDefendantId,
} from './useS3Upload.logic'

describe('resolveUploadFileDefendantId', () => {
  it('keeps the file defendant stamp', () => {
    expect(
      resolveUploadFileDefendantId(
        { defendantId: 'file-defendant' },
        'hook-defendant',
      ),
    ).toBe('file-defendant')
  })

  it('falls back to the hook defendant when the file has no party stamp', () => {
    expect(resolveUploadFileDefendantId({}, 'hook-defendant')).toBe(
      'hook-defendant',
    )
  })

  it('skips the hook defendant fallback when the file is a civil-claimant stamp', () => {
    expect(
      resolveUploadFileDefendantId(
        { civilClaimantId: 'claimant' },
        'hook-defendant',
      ),
    ).toBeUndefined()
  })

  it('keeps the defendant stamp even when a civil-claimant stamp is also present', () => {
    expect(
      resolveUploadFileDefendantId(
        { defendantId: 'file-defendant', civilClaimantId: 'claimant' },
        'hook-defendant',
      ),
    ).toBe('file-defendant')
  })
})

describe('getPendingUploadFiles', () => {
  it('picks the staged rows and the ones a failed try left behind', () => {
    const staged = { id: 'staged', percent: 0, status: FileUploadStatus.done }
    const uploaded = {
      id: 'uploaded',
      percent: 100,
      status: FileUploadStatus.done,
    }
    const failed = { id: 'failed', percent: 0, status: FileUploadStatus.error }

    expect(getPendingUploadFiles([staged, uploaded, failed])).toEqual([
      { id: 'staged', percent: 0, status: FileUploadStatus.done },
      { id: 'failed', percent: 0, status: FileUploadStatus.error },
    ])
  })
})
