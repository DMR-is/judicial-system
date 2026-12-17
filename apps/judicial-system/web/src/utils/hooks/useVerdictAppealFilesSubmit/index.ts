import { useRef, useState } from 'react'

import { FileUploadStatus } from '@judicial/island-ui/core'
import type {
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import useCase from '../useCase'
import useS3Upload, { useUploadFiles } from '../useS3Upload/useS3Upload'
import { getPendingUploadFiles } from '../useS3Upload/useS3Upload.logic'
import {
  getSubmitButtonState,
  isSubmitComplete,
  shouldSendNotification,
} from './useVerdictAppealFilesSubmit.logic'

interface Props {
  caseId: string
  verdictAppealCaseId?: string
  // The category the staged files are uploaded as.
  category: CaseFileCategory
  // The notification that tells the recipients about the files.
  notificationType: TrackedNotificationType
  // Called once every staged file is on the case and the recipients have
  // been told.
  onComplete: () => void
}

/**
 * Sending files in a verdict appeal: the files are staged, uploaded on submit,
 * and the recipients are told once at least one of them is in. A page gives
 * the category and the notification, and owns everything that is shown.
 */
const useVerdictAppealFilesSubmit = ({
  caseId,
  verdictAppealCaseId,
  category,
  notificationType,
  onComplete,
}: Props) => {
  // Covers the upload and the notification together: the staged rows read as
  // done throughout, so the box's own state cannot tell the button to wait.
  const [isSubmitting, setIsSubmitting] = useState(false)
  // The state above drives the page; this is what stops a second click that
  // lands before the page has rendered the first one's state.
  const isSubmittingRef = useRef(false)
  // Files went onto the case but the recipients were not told, so the next
  // submit tells them without uploading anything again.
  const [isNotificationOwed, setIsNotificationOwed] = useState(false)

  const {
    uploadFiles,
    allFilesDoneOrError,
    addUploadFiles,
    removeUploadFile,
    updateUploadFile,
  } = useUploadFiles()
  const { handleUpload } = useS3Upload(caseId)
  const { sendAppealNotification } = useCase()

  // Staged as done so the box shows them as ready and one can be taken out
  // again before anything has been sent; the upload itself is what the submit
  // does, and it picks them out by their untouched progress.
  const stageFiles = (files: File[]) => {
    addUploadFiles(files, { category, status: FileUploadStatus.done })
  }

  const submitButton = getSubmitButtonState(uploadFiles, isNotificationOwed)

  const submit = async () => {
    if (
      !verdictAppealCaseId ||
      isSubmittingRef.current ||
      !submitButton.hasSomethingToSend
    ) {
      return
    }

    isSubmittingRef.current = true
    setIsSubmitting(true)

    try {
      const pendingFiles = getPendingUploadFiles(uploadFiles)
      const uploadResult =
        pendingFiles.length > 0
          ? await handleUpload(pendingFiles, updateUploadFile)
          : undefined

      // The files that did get in are on the case, so the recipients are told
      // about them even when others failed. Those stay in the list for
      // another try, which tells them again.
      let owed = isNotificationOwed

      if (shouldSendNotification(uploadResult, isNotificationOwed)) {
        const sent = await sendAppealNotification(
          caseId,
          notificationType,
          verdictAppealCaseId,
        )

        owed = !sent
        setIsNotificationOwed(owed)

        if (!sent) {
          toast.error('Ekki tókst að senda tilkynningu um gögnin')
        }
      }

      if (isSubmitComplete(uploadResult, owed)) {
        onComplete()
      }
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return {
    uploadFiles,
    allFilesDoneOrError,
    isSubmitting,
    submitButton,
    stageFiles,
    removeUploadFile,
    submit,
  }
}

export default useVerdictAppealFilesSubmit
