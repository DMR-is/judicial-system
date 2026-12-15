import { useCallback, useContext, useEffect, useState } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import {
  Box,
  FileUploadStatus,
  InputFileUpload,
  Text,
} from '@judicial/island-ui/core'
import {
  DEFENDER_INDICTMENT_CASE_ROUTE,
  DEFENDER_REQUEST_CASE_ROUTE,
  PROSECUTION_INDICTMENT_CASE_CONFIRMING_ROUTE,
  PROSECUTION_INDICTMENT_CASE_OVERVIEW_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE,
  SIGNED_VERDICT_OVERVIEW_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  isAppealFileDeletionLocked,
  isCompletedCase,
  isDefenceUser,
  isIndictmentCase,
  isProsecutionUser,
  isProsecutionUserAtOffice,
  isPublicProsecutionOfficeUser,
  isPublicProsecutionUser,
  PROSECUTION_APPEAL_STATEMENT_PARTY,
} from '@judicial/judicial-system/types'
import { core, titles } from '@judicial/judicial-system-web/messages'
import {
  FormContentContainer,
  FormContext,
  FormFooter,
  Modal,
  PageHeader,
  PageLayout,
  PageTitle,
  RequestAppealRulingNotToBePublishedCheckbox,
  RulingDateLabel,
  RulingFileLabel,
  SectionHeading,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import DateLabel from '@judicial/judicial-system-web/src/components/DateLabel/DateLabel'
import {
  AppealEventType,
  CaseFileCategory,
} from '@judicial/judicial-system-web/src/graphql/schema'
import type { TUploadFile } from '@judicial/judicial-system-web/src/utils/hooks'
import {
  useAppealCase,
  useFileList,
  useS3Upload,
  useTargetAppealCaseByRulingFileId,
  useUploadFiles,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'
import {
  getAppealActorText,
  getDefenceUserPartyIds,
  isMatchingAppealCaseFile,
} from '@judicial/judicial-system-web/src/utils/utils'

import {
  canAccessVerdictAppealStatementPage,
  resolveVerdictAppealParty,
} from './Statement.logic'

interface Props {
  /**
   * When true, target the case's verdictAppealCase and use verdict-appeal
   * statement categories instead of the kæra appeal-case row.
   */
  isVerdictAppeal?: boolean
}

const Statement = ({ isVerdictAppeal = false }: Props) => {
  const { workingCase, isLoadingWorkingCase, caseNotFound, refreshCase } =
    useContext(FormContext)
  const { user } = useContext(UserContext)
  const { createAppealEventLog, isCreatingAppealEventLog } = useAppealCase()
  const { formatMessage } = useIntl()
  const router = useRouter()
  const [visibleModal, setVisibleModal] = useState<'STATEMENT_SENT'>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  // The prosecution files one statement for the whole verdict appeal, so it
  // names no party; the defence files one per represented party.
  const isProsecutionVerdictAppeal =
    isVerdictAppeal && isPublicProsecutionUser(user)
  const { defendantId, civilClaimantId } = isProsecutionVerdictAppeal
    ? PROSECUTION_APPEAL_STATEMENT_PARTY
    : isVerdictAppeal
    ? resolveVerdictAppealParty(workingCase, user, router.query)
    : getDefenceUserPartyIds(workingCase, user)
  // Defence verdict-appeal statements must name the party they are for.
  const isMissingVerdictAppealParty =
    isVerdictAppeal &&
    !isProsecutionVerdictAppeal &&
    !defendantId &&
    !civilClaimantId
  const filingPartyName = (() => {
    if (!isVerdictAppeal) {
      return undefined
    }

    if (defendantId) {
      return workingCase.defendants?.find(
        (defendant) => defendant.id === defendantId,
      )?.name
    }

    if (civilClaimantId) {
      return workingCase.civilClaimants?.find(
        (civilClaimant) => civilClaimant.id === civilClaimantId,
      )?.name
    }

    return undefined
  })()
  const {
    uploadFiles,
    allFilesDoneOrError,
    someFilesError,
    addUploadFiles,
    updateUploadFile,
    removeUploadFile,
  } = useUploadFiles(workingCase.caseFiles)

  const { onOpenFile } = useFileList({
    caseId: workingCase.id,
  })

  // Statement events target the specific appeal-case row. Verdict appeals
  // are case-level (no rulingFileId) — use the case-level verdictAppealCase.
  const rulingFileAppealCase = useTargetAppealCaseByRulingFileId()
  const targetAppealCase = isVerdictAppeal
    ? workingCase.verdictAppealCase
    : rulingFileAppealCase
  const targetAppealCaseId = targetAppealCase?.id
  const rulingFileId = isVerdictAppeal
    ? undefined
    : rulingFileAppealCase?.rulingFileId

  const { handleUpload, handleRemove } = useS3Upload(
    workingCase.id,
    defendantId,
    civilClaimantId,
    rulingFileId,
  )

  const appealStatementType = isProsecutionVerdictAppeal
    ? CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT
    : isVerdictAppeal
    ? CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT
    : isDefenceUser(user)
    ? CaseFileCategory.DEFENDANT_APPEAL_STATEMENT
    : CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT

  const appealCaseFilesType = isProsecutionVerdictAppeal
    ? CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE
    : isVerdictAppeal
    ? CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE
    : isDefenceUser(user)
    ? CaseFileCategory.DEFENDANT_APPEAL_STATEMENT_CASE_FILE
    : CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT_CASE_FILE

  // Anyone from the public prosecution office who lands here goes back to the
  // office's own overview, including staff the page turns away.
  const previousUrl = `${
    isVerdictAppeal &&
    (isPublicProsecutionUser(user) || isPublicProsecutionOfficeUser(user))
      ? PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE
      : isDefenceUser(user)
      ? isIndictmentCase(workingCase.type)
        ? DEFENDER_INDICTMENT_CASE_ROUTE
        : DEFENDER_REQUEST_CASE_ROUTE
      : isIndictmentCase(workingCase.type)
      ? isCompletedCase(workingCase.state)
        ? PROSECUTION_INDICTMENT_CASE_OVERVIEW_ROUTE
        : PROSECUTION_INDICTMENT_CASE_CONFIRMING_ROUTE
      : SIGNED_VERDICT_OVERVIEW_ROUTE
  }/${workingCase.id}`

  const canAccessVerdictAppealStatement =
    Boolean(user) &&
    canAccessVerdictAppealStatementPage(workingCase, user, {
      defendantId,
      civilClaimantId,
    })

  // A statement on a ruling appeal is filed by the office that prosecutes the
  // case. A prosecutor at another office - the reviewer at the public
  // prosecutor's office, say - can open the case but is no party to the appeal.
  // The backend refuses their statement, but only after the file is uploaded,
  // so turn them away before they can upload anything.
  const isProsecutorOutsideAppeal =
    !isVerdictAppeal &&
    isProsecutionUser(user) &&
    !isProsecutionUserAtOffice(user, workingCase.prosecutorsOffice?.id)

  useEffect(() => {
    if (isLoadingWorkingCase || !workingCase.id) {
      return
    }

    if (isProsecutorOutsideAppeal) {
      router.replace(previousUrl)
    }
  }, [
    isLoadingWorkingCase,
    workingCase.id,
    isProsecutorOutsideAppeal,
    router,
    previousUrl,
  ])

  // Overview already hides the CTA once the appeal is over; keep the direct
  // route from becoming a back door for completed / withdrawn appeals.
  useEffect(() => {
    if (!isVerdictAppeal || isLoadingWorkingCase || !user) {
      return
    }

    if (!canAccessVerdictAppealStatement) {
      router.replace(previousUrl)
    }
  }, [
    isVerdictAppeal,
    isLoadingWorkingCase,
    user,
    canAccessVerdictAppealStatement,
    router,
    previousUrl,
  ])

  const handleNextButtonClick = useCallback(async () => {
    if (isSubmitting) {
      return
    }

    // Do not file against a stale FormProvider case while the route case loads.
    if (isVerdictAppeal && isLoadingWorkingCase) {
      return
    }

    if (!targetAppealCaseId || isProsecutorOutsideAppeal) {
      return
    }

    if (isMissingVerdictAppealParty) {
      return
    }

    setIsSubmitting(true)

    try {
      const uploadResult = await handleUpload(
        uploadFiles.filter((file) => file.percent === 0),
        updateUploadFile,
      )

      if (uploadResult !== 'ALL_SUCCEEDED') {
        return
      }

      const sent = await createAppealEventLog(
        workingCase.id,
        targetAppealCaseId,
        AppealEventType.APPEAL_STATEMENT_SENT,
        isVerdictAppeal ? { defendantId, civilClaimantId } : undefined,
      )

      if (sent) {
        setVisibleModal('STATEMENT_SENT')
      }
    } finally {
      setIsSubmitting(false)
    }
  }, [
    isSubmitting,
    isVerdictAppeal,
    isLoadingWorkingCase,
    isMissingVerdictAppealParty,
    isProsecutorOutsideAppeal,
    handleUpload,
    uploadFiles,
    updateUploadFile,
    targetAppealCaseId,
    createAppealEventLog,
    workingCase.id,
    defendantId,
    civilClaimantId,
  ])

  const handleRemoveFile = (file: TUploadFile) => {
    if (file.key) {
      // Files that have been sent to the court of appeals can no longer be
      // deleted once it has registered its case number
      if (
        isAppealFileDeletionLocked(file.category, targetAppealCase, {
          defendantId: file.defendantId ?? defendantId,
          civilClaimantId: file.civilClaimantId ?? civilClaimantId,
        })
      ) {
        toast.error(
          targetAppealCase?.appealCaseNumber
            ? 'Ekki er hægt að eyða gögnum eftir að Landsréttur hefur skráð málsnúmer'
            : 'Ekki er hægt að eyða greinargerð eftir að hún hefur verið send',
        )

        return
      }

      handleRemove(file, removeUploadFile)
    } else {
      removeUploadFile(file)
    }
  }

  const handleChange = (files: File[], category: CaseFileCategory) => {
    addUploadFiles(files, {
      category,
      status: FileUploadStatus.done,
      defendantId,
      civilClaimantId,
      rulingFileId,
    })
  }

  const filter = (file: TUploadFile, category: CaseFileCategory): boolean => {
    // Verdict-appeal statements are per selected party. Do not show another
    // client's files on this page — that would enable send for the wrong party.
    // The prosecution's statement names no party.
    if (isVerdictAppeal) {
      const belongsToSelectedParty = isProsecutionVerdictAppeal
        ? !file.defendantId && !file.civilClaimantId
        : (Boolean(defendantId) && file.defendantId === defendantId) ||
          (Boolean(civilClaimantId) && file.civilClaimantId === civilClaimantId)

      if (!belongsToSelectedParty) {
        return false
      }
    }

    return isMatchingAppealCaseFile(
      workingCase,
      [category],
      file,
      user,
      rulingFileId,
    )
  }
  const appealStatementFiles = uploadFiles.filter((file) =>
    filter(file, appealStatementType),
  )

  // A user the page turns away sees no upload controls while the redirect
  // runs.
  const showFilingControls =
    !isProsecutorOutsideAppeal &&
    (!isVerdictAppeal ||
      (!isLoadingWorkingCase &&
        !caseNotFound &&
        canAccessVerdictAppealStatement))

  return (
    <PageLayout
      workingCase={workingCase}
      isLoading={isVerdictAppeal && isLoadingWorkingCase}
      notFound={isVerdictAppeal && caseNotFound}
    >
      <PageHeader
        title={
          isVerdictAppeal
            ? 'Greinargerð - Réttarvörslugátt'
            : titles.shared.appealToCourtOfAppeals
        }
      />
      {showFilingControls && (
        <>
          <FormContentContainer>
            <PageTitle>Greinargerð</PageTitle>
            <Box marginBottom={7}>
              {workingCase.courtCaseNumber && (
                <Text
                  as="h2"
                  variant="h2"
                  fontWeight="semiBold"
                  marginBottom={1}
                >
                  Mál nr. {workingCase.courtCaseNumber}
                </Text>
              )}
              {isVerdictAppeal ? (
                <>
                  {workingCase.rulingDate && (
                    <DateLabel
                      text="Máli lokið"
                      date={workingCase.rulingDate}
                      hideTime
                      as="h3"
                    />
                  )}
                  {filingPartyName && (
                    <Text variant="h5" as="h5">
                      Greinargerð fyrir {filingPartyName}
                    </Text>
                  )}
                </>
              ) : (
                <>
                  {workingCase.rulingDate && (
                    <RulingDateLabel rulingDate={workingCase.rulingDate} />
                  )}
                  <RulingFileLabel
                    caseFiles={workingCase.caseFiles}
                    rulingFileId={rulingFileId}
                  />
                  <Text variant="h5" as="h5">
                    {getAppealActorText(workingCase, targetAppealCase)}
                  </Text>
                </>
              )}
            </Box>
            {user && (
              <>
                <Box component="section" marginBottom={5}>
                  <SectionHeading title="Greinargerð" required />

                  <InputFileUpload
                    name="appealStatement"
                    files={appealStatementFiles}
                    accept={'application/pdf'}
                    title={core.uploadBoxTitle}
                    description={formatMessage(
                      {
                        id: core.uploadBoxDescription,
                        defaultMessage: core.uploadBoxDescription,
                      },
                      {
                        fileEndings: '.pdf',
                      },
                    )}
                    buttonLabel={core.uploadBoxButtonLabel}
                    onChange={(files) =>
                      handleChange(files, appealStatementType)
                    }
                    onRemove={(file) => handleRemoveFile(file)}
                    onOpenFile={(file) => onOpenFile(file)}
                    hideIcons={!allFilesDoneOrError}
                    disabled={!allFilesDoneOrError || isSubmitting}
                  />
                </Box>
                <Box
                  component="section"
                  marginBottom={isProsecutionUser(user) ? 5 : 10}
                >
                  <SectionHeading title="Gögn" marginBottom={1} />
                  <Text marginBottom={3} whiteSpace="preWrap">
                    Ef ný gögn eiga að fylgja greinargerðinni er hægt að hlaða
                    þeim upp hér að neðan.
                    {'\n'}
                    {!isIndictmentCase(workingCase.type) &&
                      !isDefenceUser(user) &&
                      'Athugið að gögn sem hér er hlaðið upp verða einungis sýnileg Landsrétti.'}
                  </Text>
                  <InputFileUpload
                    name="appealCaseFiles"
                    files={uploadFiles.filter((file) =>
                      filter(file, appealCaseFilesType),
                    )}
                    accept={'application/pdf'}
                    title={core.uploadBoxTitle}
                    description={formatMessage(
                      {
                        id: core.uploadBoxDescription,
                        defaultMessage: core.uploadBoxDescription,
                      },
                      {
                        fileEndings: '.pdf',
                      },
                    )}
                    buttonLabel={core.uploadBoxButtonLabel}
                    onChange={(files) =>
                      handleChange(files, appealCaseFilesType)
                    }
                    onRemove={(file) => handleRemoveFile(file)}
                    onOpenFile={(file) => onOpenFile(file)}
                    hideIcons={!allFilesDoneOrError}
                    disabled={!allFilesDoneOrError || isSubmitting}
                  />
                </Box>
                {!isIndictmentCase(workingCase.type) &&
                  isProsecutionUser(user) && (
                    <Box component="section">
                      <RequestAppealRulingNotToBePublishedCheckbox />
                    </Box>
                  )}
              </>
            )}
          </FormContentContainer>
          <FormContentContainer isFooter>
            <FormFooter
              previousUrl={previousUrl}
              actions={[
                {
                  text: someFilesError ? 'Reyna aftur' : 'Senda greinargerð',
                  colorScheme: someFilesError ? 'destructive' : 'default',
                  onClick: handleNextButtonClick,
                  disabled:
                    !targetAppealCaseId ||
                    appealStatementFiles.length === 0 ||
                    !allFilesDoneOrError ||
                    isCreatingAppealEventLog ||
                    isSubmitting ||
                    isMissingVerdictAppealParty,
                  loading:
                    !allFilesDoneOrError ||
                    isCreatingAppealEventLog ||
                    isSubmitting,
                  testId: 'continueButton',
                },
              ]}
            />
          </FormContentContainer>
        </>
      )}
      {visibleModal === 'STATEMENT_SENT' && (
        <Modal
          title="Greinargerð hefur verið send Landsrétti"
          text={`Tilkynning um greinargerð hefur verið send Landsrétti og ${
            isProsecutionVerdictAppeal ? 'öðrum málflytjendum' : 'aðilum máls'
          }.`}
          buttons={[
            {
              text: core.closeModal,
              onClick: () => {
                refreshCase()
                router.push(previousUrl)
              },
              variant: 'ghost',
            },
          ]}
        />
      )}
    </PageLayout>
  )
}

export default Statement
