import type { ReactNode } from 'react'
import { useContext, useEffect, useRef, useState } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import {
  Box,
  FileUploadStatus,
  InputFileUpload,
} from '@judicial/island-ui/core'
import { Feature } from '@judicial/judicial-system/types'
import { core } from '@judicial/judicial-system-web/messages'
import {
  FeatureContext,
  FormContentContainer,
  FormContext,
  FormFooter,
  Modal,
  PageHeader,
  PageLayout,
  PageTitle,
  SectionHeading,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import {
  useCase,
  useFileList,
  useS3Upload,
  useUploadFiles,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { getPendingUploadFiles } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload.logic'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import {
  getSubmitButtonState,
  isSubmitComplete,
  shouldSendNotification,
} from './VerdictAppealAddFilesSubmit.logic'
import type { VerdictAppealFileSender } from './verdictAppealFileSenders'
import { verdictAppealFileSendings } from './verdictAppealFileSenders'

interface Props {
  // Who sends the files, which settles whether the user may send them, their
  // category, the notification that follows and the page the user returns to.
  sender: VerdictAppealFileSender
  // What the page shows under its title about the case and the appeal.
  header: ReactNode
}

/**
 * Where files are sent in a verdict appeal. The files are staged here and
 * uploaded on submit, and the notification goes out once at least one of them
 * is in.
 *
 * While the case and the feature flags load the page shows the loading state,
 * and when the feature is hidden or the user may not send the files, it sends
 * the user back to the overview route. The backend enforces the same rules
 * again.
 */
const VerdictAppealAddFiles = ({ sender, header }: Props) => {
  const {
    overviewRoute,
    maySend: maySendFiles,
    caseFileCategory,
    notificationType,
    uploadInputName,
    modalText,
  } = verdictAppealFileSendings[sender]
  const { workingCase, isLoadingWorkingCase, caseNotFound, refreshCase } =
    useContext(FormContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const { user } = useContext(UserContext)
  const maySend = maySendFiles(user, workingCase.verdictAppealCase)
  const { formatMessage } = useIntl()
  const router = useRouter()
  // Covers the upload and the notification together: the staged rows read as
  // done throughout, so the box's own state cannot tell the button to wait.
  const [isSubmitting, setIsSubmitting] = useState(false)
  // The state above drives the page; this is what stops a second click that
  // lands before the page has rendered the first one's state.
  const isSubmittingRef = useRef(false)
  // Files went onto the case but the notification did not go out, so the next
  // submit sends it without uploading anything again.
  const [isNotificationOwed, setIsNotificationOwed] = useState(false)
  const [visibleModal, setVisibleModal] = useState(false)

  const verdictAppealCase = workingCase.verdictAppealCase
  const overviewUrl = `${overviewRoute}/${workingCase.id}`

  const isFeatureEnabled = features.includes(Feature.INDICTMENT_APPEAL)

  useEffect(() => {
    if (isLoadingWorkingCase || isLoadingFeatures || caseNotFound) {
      return
    }

    if (!isFeatureEnabled || !maySend) {
      router.replace(overviewUrl)
    }
  }, [
    isLoadingWorkingCase,
    isLoadingFeatures,
    caseNotFound,
    isFeatureEnabled,
    maySend,
    router,
    overviewUrl,
  ])

  const {
    uploadFiles,
    allFilesDoneOrError,
    addUploadFiles,
    removeUploadFile,
    updateUploadFile,
  } = useUploadFiles()
  const { handleUpload } = useS3Upload(workingCase.id)
  const { onOpenFile } = useFileList({ caseId: workingCase.id })
  const { sendAppealNotification } = useCase()

  // Staged as done so the box shows them as ready and the sender can take one
  // out again before anything has been sent; the upload itself is what the
  // submit does, and it picks them out by their untouched progress.
  const handleChange = (files: File[]) => {
    addUploadFiles(files, {
      category: caseFileCategory,
      status: FileUploadStatus.done,
    })
  }

  const submitButton = getSubmitButtonState(uploadFiles, isNotificationOwed)

  const submit = async () => {
    if (
      !verdictAppealCase ||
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

      // The files that did get in are on the case, so the notification goes
      // out for them even when others failed. Those stay in the list for
      // another try, which sends it again.
      let owed = isNotificationOwed

      if (shouldSendNotification(uploadResult, isNotificationOwed)) {
        const sent = await sendAppealNotification(
          workingCase.id,
          notificationType,
          verdictAppealCase.id,
        )

        owed = !sent
        setIsNotificationOwed(owed)

        if (!sent) {
          toast.error('Ekki tókst að senda tilkynningu um gögnin')
        }
      }

      if (isSubmitComplete(uploadResult, owed)) {
        refreshCase()
        setVisibleModal(true)
      }
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const isReady = !isLoadingWorkingCase && !isLoadingFeatures

  return (
    <PageLayout
      workingCase={workingCase}
      isLoading={!isReady}
      notFound={caseNotFound}
    >
      <PageHeader title="Áfrýjunarferli - Réttarvörslugátt" />
      {isReady && isFeatureEnabled && maySend && (
        <>
          <FormContentContainer>
            <PageTitle>Áfrýjunarferli</PageTitle>
            <Box component="section" marginBottom={5}>
              {header}
            </Box>
            <Box component="section" marginBottom={10}>
              <div className={stack({ gap: 3 })}>
                <SectionHeading
                  title="Hlaða upp gögnum"
                  required
                  marginBottom={0}
                />
                <InputFileUpload
                  name={uploadInputName}
                  files={uploadFiles}
                  accept="application/pdf"
                  title="Dragðu gögn hingað til að hlaða upp"
                  description={formatMessage(
                    {
                      id: core.uploadBoxDescription,
                      defaultMessage: core.uploadBoxDescription,
                    },
                    { fileEndings: '.pdf' },
                  )}
                  buttonLabel="Velja gögn til að hlaða upp"
                  onChange={handleChange}
                  // Only the row goes. A file a partly failed submit already
                  // put on the case has been announced, so it stays there.
                  onRemove={removeUploadFile}
                  onOpenFile={(file) => onOpenFile(file)}
                  // Locked for the whole submit, not just the upload: a file
                  // added or taken out while the notification is pending would
                  // miss the list the submit captured.
                  hideIcons={!allFilesDoneOrError || isSubmitting}
                  disabled={!allFilesDoneOrError || isSubmitting}
                />
              </div>
            </Box>
          </FormContentContainer>
          <FormContentContainer isFooter>
            <FormFooter
              previousUrl={overviewUrl}
              actions={[
                {
                  text: submitButton.isRetry ? 'Reyna aftur' : 'Senda gögn',
                  colorScheme: submitButton.isRetry ? 'destructive' : 'default',
                  onClick: submit,
                  disabled:
                    !submitButton.hasSomethingToSend ||
                    !allFilesDoneOrError ||
                    isSubmitting,
                  loading: !allFilesDoneOrError || isSubmitting,
                  testId: 'continueButton',
                },
              ]}
            />
          </FormContentContainer>
          {visibleModal && (
            <Modal
              title="Gögn hafa verið send"
              text={modalText}
              onClose={() => router.push(overviewUrl)}
              buttons={[
                {
                  text: core.closeModal,
                  onClick: () => router.push(overviewUrl),
                  variant: 'ghost',
                },
              ]}
            />
          )}
        </>
      )}
    </PageLayout>
  )
}

export default VerdictAppealAddFiles
