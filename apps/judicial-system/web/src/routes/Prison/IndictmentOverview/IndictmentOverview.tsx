import { useCallback, useContext } from 'react'
import { useIntl } from 'react-intl'

import type { Option } from '@judicial/island-ui/core'
import { Box, Text } from '@judicial/island-ui/core'
import { formatDate } from '@judicial/judicial-system/formatters'
import {
  Feature,
  hasGeneratedCourtRecordPdf,
  isCompletedCase,
  isRulingOrDismissalCase,
} from '@judicial/judicial-system/types'
import { core } from '@judicial/judicial-system-web/messages'
import {
  Conclusion,
  FormContentContainer,
  FormContext,
  InfoCardClosedIndictment,
  PageHeader,
  PageLayout,
  PageTitle,
  PdfButton,
  RenderFiles,
  UserContext,
  VerdictAppealConclusion,
} from '@judicial/judicial-system-web/src/components'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import {
  AppealVerdictSentToPrisonAdminPdfButton,
  getIdAndTitleForPdfButtonForRulingSentToPrisonPdf,
} from '@judicial/judicial-system-web/src/components/IndictmentCaseFilesList/IndictmentCaseFilesList'
import {
  getAppealVerdictServiceCertificateFileName,
  getSentToPrisonAdminDate,
  hasAppealVerdictServiceCertificate,
} from '@judicial/judicial-system-web/src/components/IndictmentCaseFilesList/IndictmentCaseFilesList.logic'
import { isPrisonAdminOnCourtOfAppealsVerdict } from '@judicial/judicial-system-web/src/components/InfoCard/InfoCardClosedIndictment.logic'
import { getVerdictAppealConclusion } from '@judicial/judicial-system-web/src/components/VerdictAppealConclusion/VerdictAppealConclusion.logic'
import type {
  Defendant,
  PunishmentType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  CaseFileCategory,
  CaseIndictmentRulingDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { isNonEmptyArray } from '@judicial/judicial-system-web/src/utils/arrayHelpers'
import {
  useDefendants,
  useFileList,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import { DefendantPrisonAdminCard } from './DefendantPrisonAdminCard'
import {
  getCaseAppealConclusion,
  getOverviewHeader,
  getRulingDocuments,
  getVerdictServiceDate,
  shouldShowDistrictServiceCertificate,
} from './IndictmentOverview.logic'

const IndictmentOverview = () => {
  const { user } = useContext(UserContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const { workingCase, setWorkingCase, isLoadingWorkingCase, caseNotFound } =
    useContext(FormContext)

  // Once the verdict appeal is completed the page is about the Court of
  // Appeals' verdict: its number and date head the page, and its concluding
  // words follow the district court's.
  const isIndictmentAppealEnabled = features.includes(Feature.INDICTMENT_APPEAL)
  const isCourtOfAppealsVerdict = isPrisonAdminOnCourtOfAppealsVerdict(
    workingCase,
    user,
    isIndictmentAppealEnabled,
  )
  const caseAppealConclusion = getCaseAppealConclusion(
    workingCase,
    isCourtOfAppealsVerdict,
  )
  const { caseNumber, rulingDate } = getOverviewHeader(
    workingCase,
    isCourtOfAppealsVerdict,
  )

  // Until the features are known the page cannot tell which verdict it is
  // about, and "not loaded yet" reads as hidden. Rather than head the page
  // with the district court's number and then replace it, the page waits.
  const isWaitingForFeatures =
    isLoadingFeatures &&
    isPrisonAdminOnCourtOfAppealsVerdict(workingCase, user, true)

  const { formatMessage } = useIntl()
  const { limitedAccessUpdateDefendant, updateDefendantState } = useDefendants()

  const { onOpen } = useFileList({
    caseId: workingCase.id,
  })

  const sentToPrisonAdminFiles = workingCase.caseFiles?.filter(
    (file) => file.category === CaseFileCategory.SENT_TO_PRISON_ADMIN_FILE,
  )
  const criminalRecordUpdateFile = workingCase.caseFiles?.filter(
    (file) => file.category === CaseFileCategory.CRIMINAL_RECORD_UPDATE,
  )

  const sentToPrisonAdminDate = getSentToPrisonAdminDate(
    workingCase,
    'DISTRICT_COURT',
  )
  const appealVerdictSentToPrisonAdminDate = getSentToPrisonAdminDate(
    workingCase,
    'COURT_OF_APPEALS',
  )

  const { pdfTitle, isCompletedWithRulingOrFine } =
    getIdAndTitleForPdfButtonForRulingSentToPrisonPdf(
      workingCase.indictmentRulingDecision ?? undefined,
      sentToPrisonAdminDate,
    )

  const displaySentToPrisonAdminFiles =
    (isCompletedWithRulingOrFine &&
      (sentToPrisonAdminDate || appealVerdictSentToPrisonAdminDate)) ||
    isNonEmptyArray(sentToPrisonAdminFiles)

  const rulingDocuments = getRulingDocuments(workingCase.caseFiles)
  const { hasRuling } = rulingDocuments

  // We show a court record pdf button if the case does not have a ruling
  // and it should have court sessions (not an uploaded court record)
  const showGeneratedCourtRecord = !hasRuling && workingCase.withCourtSessions
  // We disable the court record pdf button if the court record pdf does not
  // exist (should not happen)
  const hasGeneratedCourtRecord = hasGeneratedCourtRecordPdf(
    workingCase.state,
    workingCase.indictmentRulingDecision,
    workingCase.withCourtSessions,
    workingCase.courtSessions,
    user,
  )

  const handlePunishmentTypeChange = useCallback(
    (defendant: Defendant, selectedOption: Option<PunishmentType> | null) => {
      if (!selectedOption) return

      const defendantUpdate = {
        defendantId: defendant.id,
        caseId: workingCase.id,
        punishmentType: selectedOption.value,
      }

      const stateUpdate = {
        ...defendantUpdate,
        ...(defendant.openedByPrisonAdminDate
          ? {}
          : {
              openedByPrisonAdminDate: new Date().toISOString().split('T')[0],
            }),
      }

      updateDefendantState(stateUpdate, setWorkingCase)
      limitedAccessUpdateDefendant(defendantUpdate)
    },
    [
      workingCase.id,
      setWorkingCase,
      updateDefendantState,
      limitedAccessUpdateDefendant,
    ],
  )

  const handleToggleRegistration = useCallback(
    async (defendant: Defendant) => {
      const newValue = !defendant.isRegisteredInPrisonSystem

      const defendantUpdate = {
        defendantId: defendant.id,
        caseId: workingCase.id,
        isRegisteredInPrisonSystem: newValue,
      }

      updateDefendantState(defendantUpdate, setWorkingCase)

      const success = await limitedAccessUpdateDefendant(defendantUpdate)

      if (!success) {
        updateDefendantState(
          { ...defendantUpdate, isRegisteredInPrisonSystem: !newValue },
          setWorkingCase,
        )
        return
      }

      toast.success(newValue ? 'Dómur skráður' : 'Dómur afskráður')
    },
    [
      workingCase.id,
      setWorkingCase,
      updateDefendantState,
      limitedAccessUpdateDefendant,
    ],
  )

  return (
    <PageLayout
      workingCase={workingCase}
      isLoading={isLoadingWorkingCase || isWaitingForFeatures}
      notFound={caseNotFound}
    >
      <PageHeader title="Yfirlit ákæru - Réttarvörslugátt" />
      <FormContentContainer>
        <PageTitle>
          {workingCase.indictmentRulingDecision ===
          CaseIndictmentRulingDecision.FINE
            ? 'Viðurlagaákvörðun til fullnustu'
            : 'Dómur til fullnustu'}
        </PageTitle>
        <Box marginBottom={5}>
          {caseNumber && (
            <Box marginBottom={1}>
              <Text variant="h2" as="h2">
                {formatMessage(
                  { id: core.caseNumber, defaultMessage: core.caseNumber },
                  {
                    caseNumber,
                  },
                )}
              </Text>
            </Box>
          )}
          {rulingDate && (
            <Text variant="h4" as="h3">
              {`Dómsuppkvaðning ${formatDate(rulingDate, 'PPP')}`}
            </Text>
          )}
        </Box>

        {workingCase.defendants?.map((defendant) => (
          <DefendantPrisonAdminCard
            key={defendant.id}
            defendant={defendant}
            verdictServiceDate={getVerdictServiceDate(
              workingCase,
              defendant,
              isIndictmentAppealEnabled,
            )}
            onToggleRegistration={handleToggleRegistration}
            onPunishmentTypeChange={handlePunishmentTypeChange}
          />
        ))}

        <Box marginBottom={5}>
          <InfoCardClosedIndictment
            displayVerdictViewDate={false}
            displaySentToPrisonAdminDate={false}
          />
        </Box>

        {isCompletedCase(workingCase.state) &&
          isRulingOrDismissalCase(workingCase.indictmentRulingDecision) &&
          workingCase.courtSessions?.at(-1)?.ruling && (
            <Box component="section" marginBottom={5}>
              <Conclusion
                title={`${
                  workingCase.indictmentRulingDecision ===
                  CaseIndictmentRulingDecision.RULING
                    ? 'Dóms'
                    : 'Úrskurðar'
                }orð héraðsdóms`}
                conclusionText={workingCase.courtSessions?.at(-1)?.ruling}
                judgeName={workingCase.judge?.name}
              />
            </Box>
          )}
        {caseAppealConclusion && (
          <Conclusion
            title="Úrskurðarorð Landsréttar"
            conclusionText={caseAppealConclusion}
          />
        )}
        {isCourtOfAppealsVerdict && getVerdictAppealConclusion(workingCase) && (
          <Box component="section" marginBottom={5}>
            <VerdictAppealConclusion />
          </Box>
        )}
        {isNonEmptyArray(criminalRecordUpdateFile) && (
          <Box marginBottom={5}>
            <Text variant="h4" as="h4" marginBottom={1}>
              Tilkynning til sakaskrár
            </Text>
            <RenderFiles
              onOpenFile={onOpen}
              caseFiles={criminalRecordUpdateFile}
            />
          </Box>
        )}
        <Box marginBottom={5}>
          <Text variant="h4" as="h4" marginBottom={1}>
            {rulingDocuments.heading}
          </Text>
          {showGeneratedCourtRecord && (
            <PdfButton
              caseId={workingCase.id}
              title={`Þingbók ${workingCase.courtCaseNumber}.pdf`}
              pdfType="courtRecord"
              renderAs="row"
              elementId="Þingbók"
              disabled={!hasGeneratedCourtRecord}
            />
          )}
          <RenderFiles onOpenFile={onOpen} caseFiles={rulingDocuments.files} />
          {workingCase.defendants?.map((defendant) => {
            if (
              !shouldShowDistrictServiceCertificate(
                workingCase,
                defendant,
                isIndictmentAppealEnabled,
              )
            ) {
              return null
            }

            const serviceCertificateFileName = `Birtingarvottorð ${defendant.name}.pdf`

            return (
              <PdfButton
                key={defendant.id}
                caseId={workingCase.id}
                title={serviceCertificateFileName}
                pdfType="verdictServiceCertificate"
                elementId={[defendant.id, serviceCertificateFileName]}
                renderAs="row"
              />
            )
          })}
          {workingCase.defendants?.map((defendant) => {
            if (!hasAppealVerdictServiceCertificate(defendant)) {
              return null
            }

            const fileName =
              getAppealVerdictServiceCertificateFileName(defendant)

            return (
              <PdfButton
                key={`appealVerdict-${defendant.id}`}
                caseId={workingCase.id}
                title={fileName}
                pdfType="appealVerdictServiceCertificate"
                elementId={[defendant.id, fileName]}
                renderAs="row"
              />
            )
          })}
        </Box>
        {displaySentToPrisonAdminFiles && (
          <Box marginBottom={5}>
            <Text variant="h4" as="h4" marginBottom={1}>
              Fullnusta
            </Text>
            {sentToPrisonAdminFiles && sentToPrisonAdminFiles.length > 0 && (
              <RenderFiles
                onOpenFile={onOpen}
                caseFiles={sentToPrisonAdminFiles}
              />
            )}

            {isCompletedWithRulingOrFine && sentToPrisonAdminDate && (
              <PdfButton
                caseId={workingCase.id}
                title={pdfTitle}
                pdfType="rulingSentToPrisonAdmin"
                elementId={[pdfTitle]}
                renderAs="row"
              />
            )}
            {isCompletedWithRulingOrFine &&
              appealVerdictSentToPrisonAdminDate && (
                <AppealVerdictSentToPrisonAdminPdfButton
                  caseId={workingCase.id}
                  sentToPrisonAdminDate={appealVerdictSentToPrisonAdminDate}
                />
              )}
          </Box>
        )}
      </FormContentContainer>
    </PageLayout>
  )
}

export default IndictmentOverview
