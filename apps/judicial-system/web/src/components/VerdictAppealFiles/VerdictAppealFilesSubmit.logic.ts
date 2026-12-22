import { FileUploadStatus } from '@judicial/island-ui/core'
import type { UploadResult } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload'
import { getPendingUploadFiles } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload.logic'

// What a submit's upload came to, or undefined when it had nothing to upload.
type SubmitUploadResult = UploadResult | undefined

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
  uploadResult: SubmitUploadResult,
  isNotificationOwed: boolean,
): boolean =>
  isNotificationOwed ||
  uploadResult === 'ALL_SUCCEEDED' ||
  uploadResult === 'SOME_SUCCEEDED'

// Done when every listed row is on the case, which is so when this submit had
// nothing to upload or uploaded all of it, and nobody is still owed a mail.
export const isSubmitComplete = (
  uploadResult: SubmitUploadResult,
  isNotificationOwed: boolean,
): boolean =>
  (uploadResult === undefined || uploadResult === 'ALL_SUCCEEDED') &&
  !isNotificationOwed

// One press of the send button on a page that sends files in a verdict
// appeal. The files that did get in are on the case, so the recipients are
// told about them even when others failed. Those stay in the list for another
// try, which tells them again.
//
// The page gives the upload, which resolves to undefined when it has nothing
// to upload, and the notification, which resolves to whether it was sent.
export const submitVerdictAppealFiles = async ({
  upload,
  notify,
  isNotificationOwed,
}: {
  upload: () => Promise<UploadResult> | undefined
  notify: () => Promise<boolean>
  isNotificationOwed: boolean
}): Promise<{
  isComplete: boolean
  isNotificationOwed: boolean
  hasNotificationFailed: boolean
}> => {
  const uploadResult = await upload()

  let owed = isNotificationOwed
  let hasNotificationFailed = false

  if (shouldSendNotification(uploadResult, isNotificationOwed)) {
    const sent = await notify()

    owed = !sent
    hasNotificationFailed = !sent
  }

  return {
    isComplete: isSubmitComplete(uploadResult, owed),
    isNotificationOwed: owed,
    hasNotificationFailed,
  }
}
