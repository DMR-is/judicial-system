import { useContext, useEffect, useState } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import { Box, InputFileUpload, Text } from '@judicial/island-ui/core'
import { PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE } from '@judicial/judicial-system/consts'
import {
  canSendVerdictAppealCaseFiles,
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
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  useFileList,
  useVerdictAppealFilesSubmit,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'

import { getVerdictAppealAddFilesCaseNumber } from './VerdictAppealAddFiles.logic'

/**
 * Where the public prosecution office sends files in a verdict appeal to the
 * court of appeals. The files are staged here and uploaded on submit, and
 * the court and the parties are told once at least one of them is in.
 *
 * The page guards itself the way the office's appeal registration does: while
 * the case and the feature flags load it shows the loading state, and when
 * the feature is hidden or the user may not send the files, it sends the user
 * back to the overview. The backend enforces the same rules again.
 */
const VerdictAppealAddFiles = () => {
  const { workingCase, isLoadingWorkingCase, caseNotFound, refreshCase } =
    useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const { formatMessage } = useIntl()
  const router = useRouter()
  const [visibleModal, setVisibleModal] = useState(false)

  const verdictAppealCase = workingCase.verdictAppealCase
  const overviewUrl = `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE}/${workingCase.id}`

  const isFeatureEnabled = features.includes(Feature.INDICTMENT_APPEAL)
  const maySend = canSendVerdictAppealCaseFiles(user, verdictAppealCase)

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

  const { onOpenFile } = useFileList({ caseId: workingCase.id })
  const {
    uploadFiles,
    allFilesDoneOrError,
    isSubmitting,
    submitButton,
    stageFiles,
    removeUploadFile,
    submit,
  } = useVerdictAppealFilesSubmit({
    caseId: workingCase.id,
    verdictAppealCaseId: verdictAppealCase?.id,
    category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    notificationType: TrackedNotificationType.VERDICT_APPEAL_FILES_SENT,
    onComplete: () => {
      refreshCase()
      setVisibleModal(true)
    },
  })

  const isReady = !isLoadingWorkingCase && !isLoadingFeatures
  const caseNumber = getVerdictAppealAddFilesCaseNumber(workingCase)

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
              {caseNumber && (
                <Text variant="h2" as="h2">
                  {`Mál nr. ${caseNumber}`}
                </Text>
              )}
              {workingCase.rulingDate && (
                <DateLabel
                  text="Dómsuppkvaðning"
                  date={workingCase.rulingDate}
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
                  name="verdictAppealProsecutionCaseFiles"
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
                  onChange={stageFiles}
                  // Only the row goes. A file a partly failed submit already
                  // put on the case has been announced to the court and the
                  // parties, so it stays there.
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
              text="Landsréttur og málflytjendur fá tilkynningu um ný gögn í málinu."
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
