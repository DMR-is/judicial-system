import type { FC } from 'react'
import { useCallback, useContext, useState } from 'react'
import { useRouter } from 'next/router'

import { Box, FileUploadStatus } from '@judicial/island-ui/core'
import {
  DEFENDER_INDICTMENT_CASE_ROUTE,
  DISTRICT_COURT_INDICTMENT_CASE_COURT_OVERVIEW_ROUTE,
  PROSECUTION_INDICTMENT_CASE_CONFIRMING_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  type InstitutionUser,
  isDefenceUser,
  isDistrictCourtUser,
  isProsecutionUser,
  isProsecutorUser,
} from '@judicial/judicial-system/types'
import { titles } from '@judicial/judicial-system-web/messages'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  CourtCaseInfo,
  FormContentContainer,
  FormContext,
  FormFooter,
  Modal,
  PageHeader,
  PageLayout,
  PageTitle,
  ProsecutorCaseInfo,
  SectionHeading,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import type { FileWithPreviewURL } from '@judicial/judicial-system-web/src/components/UploadFiles/UploadFiles'
import UploadFiles from '@judicial/judicial-system-web/src/components/UploadFiles/UploadFiles'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  formatDateForServer,
  useCase,
  useS3Upload,
  useUploadFiles,
} from '@judicial/judicial-system-web/src/utils/hooks'
import {
  isCaseCivilClaimantLegalSpokesperson,
  isCaseCivilClaimantSpokesperson,
  isCaseDefendantDefender,
} from '@judicial/judicial-system-web/src/utils/utils'

import { SelectCaseFileRepresentative } from './SelectCaseFileRepresentative'
import { strings } from './AddFiles.strings'

// Mirrors the CASE_FILES_UPDATED entries in notification rolesRules.
// District court users (and prosecutor representatives) reuse this screen for
// uploads but are not allowed to send that notification type — calling it
// produces a swallowed 403 in Datadog.
const canSendCaseFilesUpdatedNotification = (user?: InstitutionUser): boolean =>
  isProsecutorUser(user) || isDefenceUser(user)

const getUserProps = (user: User | undefined, workingCase: WorkingCase) => {
  const getCaseInfoNode = (workingCase: WorkingCase) => (
    <Box marginBottom={5}>
      <ProsecutorCaseInfo workingCase={workingCase} />
    </Box>
  )
  if (isDefenceUser(user)) {
    const caseFileCategory = isCaseDefendantDefender(user, workingCase)
      ? CaseFileCategory.DEFENDANT_CASE_FILE
      : isCaseCivilClaimantLegalSpokesperson(user, workingCase)
      ? CaseFileCategory.CIVIL_CLAIMANT_LEGAL_SPOKESPERSON_CASE_FILE
      : isCaseCivilClaimantSpokesperson(user, workingCase)
      ? CaseFileCategory.CIVIL_CLAIMANT_SPOKESPERSON_CASE_FILE
      : CaseFileCategory.CASE_FILE // should never happen
    return {
      caseFileCategory: caseFileCategory,
      previousRoute: DEFENDER_INDICTMENT_CASE_ROUTE,
      getCaseInfoNode,
      hasFileRepresentativeSelection: false,
    }
  } else if (isDistrictCourtUser(user)) {
    return {
      previousRoute: DISTRICT_COURT_INDICTMENT_CASE_COURT_OVERVIEW_ROUTE,
      getCaseInfoNode: (workingCase: WorkingCase) => (
        <CourtCaseInfo workingCase={workingCase} />
      ),
      hasFileRepresentativeSelection: true,
    }
  }
  return {
    caseFileCategory: CaseFileCategory.PROSECUTOR_CASE_FILE,
    previousRoute: PROSECUTION_INDICTMENT_CASE_CONFIRMING_ROUTE,
    getCaseInfoNode,
    hasFileRepresentativeSelection: false,
  }
}

const AddFiles: FC = () => {
  const { workingCase, isLoadingWorkingCase, caseNotFound } =
    useContext(FormContext)
  const [editCount, setEditCount] = useState(0)
  const [visibleModal, setVisibleModal] = useState<'confirmation'>()
  const [isUploading, setIsUploading] = useState(false)
  const router = useRouter()
  const { user } = useContext(UserContext)
  const {
    previousRoute: previousRouteType,
    caseFileCategory,
    getCaseInfoNode,
    hasFileRepresentativeSelection,
  } = getUserProps(user, workingCase)

  const previousRoute = `${previousRouteType}/${workingCase.id}`

  // states used when a user submits files on behalf of a case file
  // representative
  const [submissionInfo, setSubmissionInfo] = useState<{
    submitterName?: string
    caseFileCategory?: CaseFileCategory
    submissionDate: Date
  }>({ submissionDate: new Date() })

  const {
    uploadFiles,
    allFilesDoneOrError,
    someFilesError,
    addUploadFiles,
    removeUploadFile,
    updateUploadFile,
    uploadPendingFiles,
  } = useUploadFiles()
  const { handleUpload } = useS3Upload(workingCase.id)
  const { sendNotification } = useCase()

  const addFiles = (files: FileWithPreviewURL[]) => {
    addUploadFiles(
      files,
      {
        status: FileUploadStatus.done,
        submissionDate: formatDateForServer(submissionInfo.submissionDate),
        fileRepresentative: submissionInfo.submitterName,
        category: submissionInfo.caseFileCategory ?? caseFileCategory,
      },
      true,
    )
  }

  const handleCaseFileRepresentativeUpdate = (update: {
    submitterName?: string | null
    caseFileCategory?: CaseFileCategory | null
    submissionDate?: Date
  }) => {
    const currentSubmitterName =
      update.submitterName ?? submissionInfo.submitterName
    const currentSubmissionDate =
      update.submissionDate ?? submissionInfo.submissionDate
    const currentCaseFileCategory =
      update.caseFileCategory ?? submissionInfo.caseFileCategory

    setSubmissionInfo({
      submitterName: currentSubmitterName,
      caseFileCategory: currentCaseFileCategory,
      submissionDate: currentSubmissionDate,
    })

    uploadFiles.forEach((file) => {
      updateUploadFile({
        ...file,
        fileRepresentative: currentSubmitterName,
        submissionDate: formatDateForServer(currentSubmissionDate),
        category: currentCaseFileCategory ?? caseFileCategory,
      })
    })
  }

  const handleRename = useCallback(
    async (fileId: string, newName: string, newDisplayDate: string) => {
      const fileToUpdate = uploadFiles.find((file) => file.id === fileId)

      if (!fileToUpdate) {
        return
      }

      updateUploadFile({
        ...fileToUpdate,
        userGeneratedFilename: newName,
        displayDate: newDisplayDate,
      })
    },
    [updateUploadFile, uploadFiles],
  )

  const handleNextButtonClick = useCallback(async () => {
    const uploadResult = await uploadPendingFiles(handleUpload)

    if (
      uploadResult !== 'NONE_SUCCEEDED' &&
      canSendCaseFilesUpdatedNotification(user)
    ) {
      // Some files were added successfully so we send a notification
      await sendNotification(
        workingCase.id,
        TrackedNotificationType.CASE_FILES_UPDATED,
      )
    }

    setVisibleModal(undefined)

    if (uploadResult === 'ALL_SUCCEEDED') {
      router.push(previousRoute)
    }
  }, [
    handleUpload,
    uploadPendingFiles,
    sendNotification,
    user,
    workingCase.id,
    router,
    previousRoute,
  ])

  const CaseInfo = getCaseInfoNode(workingCase)
  const hasValidFileRepresentativeSelection =
    !hasFileRepresentativeSelection ||
    Boolean(
      submissionInfo.submitterName &&
        submissionInfo.caseFileCategory &&
        submissionInfo.submissionDate,
    )

  return (
    <PageLayout
      workingCase={workingCase}
      isLoading={isLoadingWorkingCase}
      notFound={caseNotFound}
    >
      <PageHeader title={titles.prosecutor.indictments.overview} />
      <FormContentContainer>
        <PageTitle>{strings.heading}</PageTitle>
        {CaseInfo}
        <SectionHeading
          title={strings.uploadFilesHeading}
          description={`Gögnin verða að hafa lýsandi skráarheiti.${
            isProsecutionUser(user)
              ? ' Athugið að viðbótar rafrænum gögnum er bætt við málið í gegnum Réttarvörslugáttargluggann í LÖKE.'
              : ''
          }`}
        />
        <UploadFiles
          files={uploadFiles}
          onChange={addFiles}
          onDelete={removeUploadFile}
          onRename={handleRename}
          setEditCount={setEditCount}
        />
        {hasFileRepresentativeSelection && (
          <SelectCaseFileRepresentative
            submitterName={submissionInfo.submitterName}
            caseFileCategory={submissionInfo.caseFileCategory}
            submissionDate={submissionInfo.submissionDate}
            handleCaseFileRepresentativeUpdate={
              handleCaseFileRepresentativeUpdate
            }
          />
        )}
      </FormContentContainer>
      <FormContentContainer isFooter>
        <FormFooter
          previousUrl={previousRoute}
          actions={[
            {
              text: someFilesError
                ? strings.tryUploadAgain
                : strings.nextButtonText,
              colorScheme: someFilesError ? 'destructive' : 'default',
              onClick: () => setVisibleModal('confirmation'),
              disabled:
                uploadFiles.length === 0 ||
                !allFilesDoneOrError ||
                editCount > 0 ||
                !hasValidFileRepresentativeSelection,
              testId: 'continueButton',
            },
          ]}
        />
      </FormContentContainer>
      {visibleModal === 'confirmation' && (
        <Modal
          title={strings.filesSentModalTitle}
          text={strings.filesSentModalText}
          buttons={[
            {
              text: strings.filesDismissedModalButtonText,
              onClick: () => setVisibleModal(undefined),
              variant: 'ghost',
            },
            {
              text: strings.filesConfirmedModalButtonText,
              onClick: async () => {
                setIsUploading(true)

                try {
                  await handleNextButtonClick()
                } finally {
                  setIsUploading(false)
                }
              },
              isLoading: isUploading,
              isDisabled: !allFilesDoneOrError,
            },
          ]}
          onClose={() => setVisibleModal(undefined)}
        />
      )}
    </PageLayout>
  )
}

export default AddFiles
