import { FileUploadStatus } from '@judicial/island-ui/core'
import type { UploadResult } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload'

import {
  getSubmitButtonState,
  isSubmitComplete,
  shouldSendNotification,
  submitVerdictAppealFiles,
} from './VerdictAppealFilesSubmit.logic'

const staged = { percent: 0, status: FileUploadStatus.done }
const failed = { percent: 0, status: FileUploadStatus.error }
const uploaded = { percent: 100, status: FileUploadStatus.done }

describe('getSubmitButtonState', () => {
  it.each([
    [
      'has nothing to send with no rows',
      [],
      false,
      { hasSomethingToSend: false, isRetry: false },
    ],
    [
      'sends staged rows',
      [staged],
      false,
      { hasSomethingToSend: true, isRetry: false },
    ],
    [
      'retries a failed row',
      [uploaded, failed],
      false,
      { hasSomethingToSend: true, isRetry: true },
    ],
    // e.g. a partly failed submit whose failed row was then taken out
    [
      'has nothing to send when every row is uploaded and nobody is owed a mail',
      [uploaded],
      false,
      { hasSomethingToSend: false, isRetry: false },
    ],
    [
      'retries a notification that was not sent',
      [uploaded],
      true,
      { hasSomethingToSend: true, isRetry: true },
    ],
  ])('%s', (_name, files, isNotificationOwed, expected) => {
    expect(getSubmitButtonState(files, isNotificationOwed)).toEqual(expected)
  })
})

describe('shouldSendNotification', () => {
  it.each<[UploadResult | undefined, boolean, boolean]>([
    ['ALL_SUCCEEDED', false, true],
    ['SOME_SUCCEEDED', false, true],
    ['NONE_SUCCEEDED', false, false],
    [undefined, false, false],
    ['NONE_SUCCEEDED', true, true],
    [undefined, true, true],
  ])(
    'after upload %s with a notification owed %s: %s',
    (uploadResult, isNotificationOwed, expected) => {
      expect(shouldSendNotification(uploadResult, isNotificationOwed)).toBe(
        expected,
      )
    },
  )
})

describe('isSubmitComplete', () => {
  it.each<[UploadResult | undefined, boolean, boolean]>([
    ['ALL_SUCCEEDED', false, true],
    [undefined, false, true],
    ['SOME_SUCCEEDED', false, false],
    ['NONE_SUCCEEDED', false, false],
    ['ALL_SUCCEEDED', true, false],
    [undefined, true, false],
  ])(
    'after upload %s with a notification owed %s: %s',
    (uploadResult, isNotificationOwed, expected) => {
      expect(isSubmitComplete(uploadResult, isNotificationOwed)).toBe(expected)
    },
  )
})

describe('submitVerdictAppealFiles', () => {
  const submit = async ({
    uploadResult,
    isSent = true,
    isNotificationOwed = false,
  }: {
    uploadResult?: UploadResult
    isSent?: boolean
    isNotificationOwed?: boolean
  }) => {
    const upload = jest.fn(() =>
      uploadResult === undefined ? undefined : Promise.resolve(uploadResult),
    )
    const notify = jest.fn().mockResolvedValue(isSent)

    const result = await submitVerdictAppealFiles({
      upload,
      notify,
      isNotificationOwed,
    })

    return { result, upload, notify }
  }

  it('tells the recipients once and completes when every file got in', async () => {
    const { result, upload, notify } = await submit({
      uploadResult: 'ALL_SUCCEEDED',
    })

    expect(upload).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      isComplete: true,
      isNotificationOwed: false,
      hasNotificationFailed: false,
    })
  })

  it('tells the recipients about the files that got in and stays open when others failed', async () => {
    const { result, notify } = await submit({ uploadResult: 'SOME_SUCCEEDED' })

    expect(notify).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      isComplete: false,
      isNotificationOwed: false,
      hasNotificationFailed: false,
    })
  })

  it('tells nobody when no file got in', async () => {
    const { result, notify } = await submit({ uploadResult: 'NONE_SUCCEEDED' })

    expect(notify).not.toHaveBeenCalled()
    expect(result).toEqual({
      isComplete: false,
      isNotificationOwed: false,
      hasNotificationFailed: false,
    })
  })

  it('owes the notification when it could not be sent', async () => {
    const { result } = await submit({
      uploadResult: 'ALL_SUCCEEDED',
      isSent: false,
    })

    expect(result).toEqual({
      isComplete: false,
      isNotificationOwed: true,
      hasNotificationFailed: true,
    })
  })

  it('sends an owed notification when there is nothing left to upload', async () => {
    const { result, notify } = await submit({ isNotificationOwed: true })

    expect(notify).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      isComplete: true,
      isNotificationOwed: false,
      hasNotificationFailed: false,
    })
  })
})
