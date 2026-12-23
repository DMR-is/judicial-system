import type { FC } from 'react'
import { useCallback, useContext, useEffect, useState } from 'react'
import { useRouter } from 'next/router'

import { Box, FileUploadStatus, Select } from '@judicial/island-ui/core'
import {
  DEFENDER_INDICTMENT_CASE_ROUTE,
  DISTRICT_COURT_INDICTMENT_CASE_COURT_OVERVIEW_ROUTE,
  getUserDashboardRoute,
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
  FeatureContext,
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
import {
  getVerdictAppealAdditionalFilesPartyOptions,
  getVerdictAppealAdditionalFilesRoutes,
  getVerdictAppealAdditionalFilesUpload,
} from '@judicial/judicial-system-web/src/components/VerdictAppealAdditionalFiles/VerdictAppealAdditionalFiles.logic'
import { submitVerdictAppealFiles } from '@judicial/judicial-system-web/src/components/VerdictAppealFiles/VerdictAppealFilesSubmit.logic'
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
import { getPendingUploadFiles } from '@judicial/judicial-system-web/src/utils/hooks/useS3Upload/useS3Upload.logic'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'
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

interface Props {
  // Adds additional files to the verdict appeal of a completed case rather
  // than to the case before the district court. Who may, in which category,
  // and who is told about the files, is then the appeal's to say.
  isVerdictAppeal?: boolean
}

const AddFiles: FC<Props> = ({ isVerdictAppeal = false }) => {
  const { workingCase, isLoadingWorkingCase, caseNotFound } =
    useContext(FormContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const [editCount, setEditCount] = useState(0)
  const [visibleModal, setVisibleModal] = useState<'confirmation'>()
  // A mail about files already added to a verdict appeal that did not go out.
  const [isNotificationOwed, setIsNotificationOwed] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const router = useRouter()
  const { user } = useContext(UserContext)
  const userProps = getUserProps(user, workingCase)
  const { getCaseInfoNode } = userProps
  const verdictAppealUpload = isVerdictAppeal
    ? getVerdictAppealAdditionalFilesUpload(workingCase, user, features)
    : undefined
  // The party an advocate of several adds the files for.
  const [verdictAppealPartyIndex, setVerdictAppealPartyIndex] = useState(0)
  // Falls back to the first party if a refetch left the chosen one behind.
  const verdictAppealParty =
    verdictAppealUpload?.parties[verdictAppealPartyIndex] ??
    verdictAppealUpload?.parties[0]
  const caseFileCategory = isVerdictAppeal
    ? verdictAppealUpload?.category
    : userProps.caseFileCategory
  const hasFileRepresentativeSelection =
    !isVerdictAppeal && userProps.hasFileRepresentativeSelection

  const previousRoute = `${
    isVerdictAppeal
      ? getVerdictAppealAdditionalFilesRoutes(user).overview
      : userProps.previousRoute
  }/${workingCase.id}`

  // The page guards itself: someone who may add nothing to the appeal goes
  // back to the overview once the case and the feature flags have loaded.
  const isReady = !isLoadingWorkingCase && !isLoadingFeatures
  const isTurnedAway = isVerdictAppeal && isReady && !verdictAppealUpload

  useEffect(() => {
    if (isTurnedAway && !caseNotFound) {
      // The overview is the one of the two sides that add files. Anyone else
      // who finds their way here goes to their case lists.
      router.replace(
        isDefenceUser(user) || isProsecutionUser(user)
          ? previousRoute
          : getUserDashboardRoute(user),
      )
    }
  }, [isTurnedAway, caseNotFound, router, previousRoute, user])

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
  const { sendNotification, sendAppealNotification } = useCase()

  const addFiles = (files: FileWithPreviewURL[]) => {
    addUploadFiles(
      files,
      {
        status: FileUploadStatus.done,
        submissionDate: formatDateForServer(submissionInfo.submissionDate),
        fileRepresentative: submissionInfo.submitterName,
        category: submissionInfo.caseFileCategory ?? caseFileCategory,
        defendantId: verdictAppealParty?.defendantId,
        civilClaimantId: verdictAppealParty?.civilClaimantId,
      },
      true,
    )
  }

  const handleVerdictAppealPartyChange = (partyIndex: number) => {
    const party = verdictAppealUpload?.parties[partyIndex]

    setVerdictAppealPartyIndex(partyIndex)

    // Explicit nulls: the files already listed must not keep the party they
    // were listed under.
    uploadFiles.forEach((file) => {
      updateUploadFile({
        ...file,
        defendantId: party?.defendantId ?? null,
        civilClaimantId: party?.civilClaimantId ?? null,
      })
    })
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
    // Files added to a verdict appeal are announced to those on the appeal,
    // not to the parties of the case before the district court. They cannot
    // be taken back, so a mail that failed stays owed: the page keeps the
    // user here, and the next press sends it without uploading anything.
    if (isVerdictAppeal) {
      const verdictAppealCaseId = workingCase.verdictAppealCase?.id
      const result = await submitVerdictAppealFiles({
        upload: () =>
          getPendingUploadFiles(uploadFiles).length > 0
            ? uploadPendingFiles(handleUpload)
            : undefined,
        notify: async () =>
          Boolean(verdictAppealCaseId) &&
          sendAppealNotification(
            workingCase.id,
            TrackedNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
            verdictAppealCaseId ?? '',
          ),
        isNotificationOwed,
      })

      setIsNotificationOwed(result.isNotificationOwed)
      setVisibleModal(undefined)

      if (result.hasNotificationFailed) {
        toast.error('Ekki tókst að senda tilkynningu um gögnin')
      }

      if (result.isComplete) {
        router.push(previousRoute)
      }

      return
    }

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
    sendAppealNotification,
    isVerdictAppeal,
    isNotificationOwed,
    uploadFiles,
    workingCase.verdictAppealCase?.id,
    user,
    workingCase.id,
    router,
    previousRoute,
  ])

  const CaseInfo = getCaseInfoNode(workingCase)
  const verdictAppealPartyOptions = getVerdictAppealAdditionalFilesPartyOptions(
    workingCase,
    verdictAppealUpload?.parties ?? [],
  )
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
      isLoading={
        isVerdictAppeal
          ? !isReady || (isTurnedAway && !caseNotFound)
          : isLoadingWorkingCase
      }
      notFound={caseNotFound}
    >
      <PageHeader title={titles.prosecutor.indictments.overview} />
      <FormContentContainer>
        <PageTitle>{strings.heading}</PageTitle>
        {CaseInfo}
        <SectionHeading
          title={strings.uploadFilesHeading}
          description={`Gögnin verða að hafa lýsandi skráarheiti.${
            isProsecutionUser(user) && !isVerdictAppeal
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
        {verdictAppealUpload && verdictAppealUpload.parties.length > 1 && (
          <Box marginTop={5}>
            <SectionHeading title="Fyrir hvern eru gögnin lögð fram?" />
            <Select
              name="verdictAppealParty"
              label="Aðili"
              options={verdictAppealPartyOptions}
              value={
                verdictAppealPartyOptions[verdictAppealPartyIndex] ??
                verdictAppealPartyOptions[0]
              }
              onChange={(option) =>
                handleVerdictAppealPartyChange(Number(option?.value ?? 0))
              }
              required
            />
          </Box>
        )}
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
              // An owed mail can still be sent after its rows are cleared
              // from the list: the files themselves are on the appeal.
              disabled:
                (uploadFiles.length === 0 && !isNotificationOwed) ||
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
