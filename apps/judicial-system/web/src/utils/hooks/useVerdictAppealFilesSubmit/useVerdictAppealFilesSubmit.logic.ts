import { FileUploadStatus } from '@judicial/island-ui/core'

import { getPendingUploadFiles } from '../useS3Upload/useS3Upload.logic'

// The result of useS3Upload's handleUpload ('ALL_SUCCEEDED', 'SOME_SUCCEEDED'
// or 'NONE_SUCCEEDED'), or undefined when the submit had nothing to upload.
type UploadResult = string | undefined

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

// The recipients are told when this submit put a file on the case, or when
// telling them about earlier files failed. A submit that uploaded nothing new
// tells nobody anything new.
export const shouldSendNotification = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  isNotificationOwed ||
  uploadResult === 'ALL_SUCCEEDED' ||
  uploadResult === 'SOME_SUCCEEDED'

// Done when every listed row is on the case, which is so when this submit had
// nothing to upload or uploaded all of it, and nobody is still owed a mail.
export const isSubmitComplete = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  (uploadResult === undefined || uploadResult === 'ALL_SUCCEEDED') &&
  !isNotificationOwed
