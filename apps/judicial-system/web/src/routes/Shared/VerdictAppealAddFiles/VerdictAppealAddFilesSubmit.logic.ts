import { FileUploadStatus } from '@judicial/island-ui/core'

// The submit of a screen that sends files in a verdict appeal and then tells
// someone about them: it uploads the rows the case does not have yet, and
// sends one notification for what it uploaded.

// The result of useS3Upload's handleUpload ('ALL_SUCCEEDED', 'SOME_SUCCEEDED'
// or 'NONE_SUCCEEDED'), or undefined when the submit had nothing to upload.
type UploadResult = string | undefined

// A row the case does not have yet: staged and untouched, or left at no
// progress by a try that failed.
export const getPendingUploadFiles = <T extends { percent?: number }>(
  files: T[],
): T[] => files.filter((file) => file.percent === 0)

// What the submit button has to do: whether there is anything to send at all,
// and whether it is a second try at something that failed.
export const getSubmitButtonState = (
  files: { percent?: number; status?: FileUploadStatus }[],
  isNotificationOwed: boolean,
): { hasSomethingToSend: boolean; isRetry: boolean } => ({
  hasSomethingToSend:
    getPendingUploadFiles(files).length > 0 || isNotificationOwed,
  isRetry:
    isNotificationOwed ||
    files.some((file) => file.status === FileUploadStatus.error),
})

// The notification goes out when this submit put a file on the case, or when
// sending it for earlier files failed. A submit that uploaded nothing new has
// nothing new to tell.
export const shouldSendNotification = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  isNotificationOwed ||
  uploadResult === 'ALL_SUCCEEDED' ||
  uploadResult === 'SOME_SUCCEEDED'

// Done when every listed row is on the case, which is so when this submit had
// nothing to upload or uploaded all of it, and no notification is still owed.
export const isSubmitComplete = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  (uploadResult === undefined || uploadResult === 'ALL_SUCCEEDED') &&
  !isNotificationOwed
