import { FileUploadStatus } from '@judicial/island-ui/core'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  getEarliestStandingAppealDate,
  getStandingAppealSummonsDefendants,
} from '@judicial/judicial-system-web/src/routes/PublicProsecutor/Indictments/AppealSummons/AppealSummons.logic'

// When the verdict was first appealed, the same date the appeal summons
// screen shows: the earliest standing appeal of any defendant.
export const getVerdictAppealDate = (
  workingCase: Pick<WorkingCase, 'defendants' | 'verdictAppealCase'>,
): string | undefined =>
  getEarliestStandingAppealDate(getStandingAppealSummonsDefendants(workingCase))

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

// The public prosecution office is told when this submit put a file on the
// case, or when telling it about earlier files failed. A submit that uploaded
// nothing new tells it nothing new.
export const shouldSendNotification = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  isNotificationOwed ||
  uploadResult === 'ALL_SUCCEEDED' ||
  uploadResult === 'SOME_SUCCEEDED'

// Done when every listed row is on the case, which is so when this submit had
// nothing to upload or uploaded all of it, and the office is not still owed a
// mail.
export const isSubmitComplete = (
  uploadResult: UploadResult,
  isNotificationOwed: boolean,
): boolean =>
  (uploadResult === undefined || uploadResult === 'ALL_SUCCEEDED') &&
  !isNotificationOwed
