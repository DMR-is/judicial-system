import { useContext, useEffect, useRef, useState } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import {
  Box,
  FileUploadStatus,
  InputFileUpload,
  Text,
} from '@judicial/island-ui/core'
import { DISTRICT_COURT_INDICTMENT_CASE_COMPLETED_ROUTE } from '@judicial/judicial-system/consts'
import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  Feature,
} from '@judicial/judicial-system/types'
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
import DateLabel from '@judicial/judicial-system-web/src/components/DateLabel/DateLabel'
import {
  getSubmitButtonState,
  submitVerdictAppealFiles,
} from '@judicial/judicial-system-web/src/components/VerdictAppealFiles/VerdictAppealFilesSubmit.logic'
import {
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  useCase,
  useFileList,
  useS3Upload,
  useUploadFiles,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { getPendingUploadFiles } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload.logic'
import {
  getEarliestStandingAppealDate,
  getStandingAppealSummonsDefendants,
} from '@judicial/judicial-system-web/src/utils/standingVerdictAppeals'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

/**
 * Where the district court sends the files of a verdict appeal that the public
 * prosecution office asked for when it sent an appeal summons to the court of
 * appeals. The files are staged here and uploaded on submit, and the office is
 * told once at least one of them is in.
 *
 * While the case and the feature flags load the page shows the loading state,
 * and when the feature is hidden or the user may not send the files, it sends
 * the user back to the completed case. The backend enforces the same rules
 * again.
 */
const VerdictAppealAddFiles = () => {
  const { workingCase, isLoadingWorkingCase, caseNotFound, refreshCase } =
    useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const { formatMessage } = useIntl()
  const router = useRouter()
  // Covers the upload and the notification together: the staged rows read as
  // done throughout, so the box's own state cannot tell the button to wait.
  const [isSubmitting, setIsSubmitting] = useState(false)
  // The state above drives the page; this is what stops a second click that
  // lands before the page has rendered the first one's state.
  const isSubmittingRef = useRef(false)
  // Files went onto the case but the office was not told, so the next submit
  // tells it without uploading anything again.
  const [isNotificationOwed, setIsNotificationOwed] = useState(false)
  const [visibleModal, setVisibleModal] = useState(false)

  const verdictAppealCase = workingCase.verdictAppealCase
  const overviewUrl = `${DISTRICT_COURT_INDICTMENT_CASE_COMPLETED_ROUTE}/${workingCase.id}`

  const isFeatureEnabled = features.includes(Feature.INDICTMENT_APPEAL)
  const maySend = canSendDistrictCourtVerdictAppealCaseFiles(
    user,
    verdictAppealCase,
  )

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

  // Staged as done so the box shows them as ready and the court can take one
  // out again before anything has been sent; the upload itself is what the
  // submit does, and it picks them out by their untouched progress.
  const handleChange = (files: File[]) => {
    addUploadFiles(files, {
      category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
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
      const result = await submitVerdictAppealFiles({
        upload: () =>
          pendingFiles.length > 0
            ? handleUpload(pendingFiles, updateUploadFile)
            : undefined,
        notify: () =>
          sendAppealNotification(
            workingCase.id,
            TrackedNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
            verdictAppealCase.id,
          ),
        isNotificationOwed,
      })

      setIsNotificationOwed(result.isNotificationOwed)

      if (result.hasNotificationFailed) {
        toast.error('Ekki tókst að senda tilkynningu um gögnin')
      }

      if (result.isComplete) {
        refreshCase()
        setVisibleModal(true)
      }
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const isReady = !isLoadingWorkingCase && !isLoadingFeatures
  // The same date the appeal summons screen shows: the earliest of the
  // defendants' standing appeal dates. Where both sides appealed for a
  // defendant, the prosecution's date is the one that counts for them.
  const appealDate = getEarliestStandingAppealDate(
    getStandingAppealSummonsDefendants(workingCase),
  )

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
              {workingCase.courtCaseNumber && (
                <Text variant="h2" as="h2">
                  {`Mál nr. ${workingCase.courtCaseNumber}`}
                </Text>
              )}
              {workingCase.rulingDate && (
                <DateLabel
                  text="Máli lokið"
                  date={workingCase.rulingDate}
                  hideTime
                  as="h3"
                />
              )}
              {appealDate && (
                <DateLabel
                  text="Dómi áfrýjað"
                  date={appealDate}
                  hideTime
                  as="h3"
                />
              )}
            </Box>
            <Box component="section" marginBottom={10}>
              <div className={stack({ gap: 3 })}>
                <SectionHeading
                  title="Hlaða upp gögnum"
                  required
                  marginBottom={0}
                />
                <InputFileUpload
                  name="verdictAppealDistrictCourtCaseFiles"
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
                  // put on the case has been announced to the public
                  // prosecution office, so it stays there.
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
              text="Ríkissaksóknari fær tilkynningu um ný gögn í málinu."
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
