import type { FC } from 'react'
import { Fragment, useCallback, useContext, useState } from 'react'
import { useIntl } from 'react-intl'
import { AnimatePresence } from 'motion/react'
import { useRouter } from 'next/router'

import { AlertMessage, Box, Button, Text } from '@judicial/island-ui/core'
import {
  DEFENDER_INDICTMENT_CASE_ADD_FILES_ROUTE,
  DEFENDER_INDICTMENT_CASE_APPEAL_ROUTE,
  DEFENDER_INDICTMENT_CASE_STATEMENT_ROUTE,
  getStandardUserDashboardRoute,
} from '@judicial/judicial-system/consts'
import {
  formatDate,
  normalizeAndFormatNationalId,
} from '@judicial/judicial-system/formatters'
import {
  Feature,
  findAppealStatementDeadline,
  hasFiledAppealStatement,
  isCompletedCase,
  isRulingOrDismissalCase,
  isStandingVerdictAppellant,
  isSuccessfulServiceStatus,
} from '@judicial/judicial-system/types'
import { titles } from '@judicial/judicial-system-web/messages'
import type { ContextMenuItem } from '@judicial/judicial-system-web/src/components'
import {
  AllIndictmentCaseFiles,
  AlternativeServiceAnnouncement,
  AppealCourtSessionScheduledCard,
  AppealRulingModifiedAlert,
  Conclusion,
  CourtCaseInfo,
  DefenderVerdictTimelineCard,
  FeatureContext,
  FormContentContainer,
  FormContext,
  FormFooter,
  IndictmentCaseScheduledCard,
  InfoCardActiveIndictment,
  InfoCardClosedIndictment,
  Modal,
  PageHeader,
  PageLayout,
  PageTitle,
  RulingModifiedAlert,
  serviceAnnouncementsStrings,
  SpokespersonVerdictTimelineCard,
  UserContext,
  VerdictAppealConclusion,
  VerdictAppealFiles,
  ZipButton,
} from '@judicial/judicial-system-web/src/components'
import { hasVerdictServiceDecision } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/DefenderVerdictTimelineCard.logic'
import { withCivilClaimantName } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/SpokespersonVerdictTimelineCard.logic'
import VerdictStatusAlert from '@judicial/judicial-system-web/src/components/VerdictStatusAlert/VerdictStatusAlert'
import type {
  CivilClaimant,
  Defendant,
  Subpoena,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
  CaseIndictmentRulingDecision,
  CaseState,
  IndictmentDecision,
  ServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  useAppealCase,
  useAppealCaseBanner,
  useAppealCaseModals,
} from '@judicial/judicial-system-web/src/utils/hooks'
import useVerdict from '@judicial/judicial-system-web/src/utils/hooks/useVerdict'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import {
  isCaseCivilClaimantSpokesperson,
  isCaseDefendantDefender,
  shouldDisplayGeneratedPdfFiles,
} from '@judicial/judicial-system-web/src/utils/utils'

import type { VerdictAppealAction } from './verdictAppealActions.logic'
import {
  canDefenderFileVerdictStatementOf,
  canSpokespersonFileVerdictStatementOf,
  getAppealSpokespersonCivilClaimants,
  getVerdictAppealActions,
  isConfirmedAppealDefenderOf,
  isVerdictAppealOpen,
} from './verdictAppealActions.logic'

interface ServiceAnnouncementProps {
  defendant: Defendant
  subpoena: Subpoena
}

const ServiceAnnouncement: FC<ServiceAnnouncementProps> = (props) => {
  const { defendant, subpoena } = props

  const getTitle = (defendantName?: string | null): string => {
    const successMessage = serviceAnnouncementsStrings.serviceStatusSuccess

    return defendantName
      ? `${successMessage} - ${defendantName}`
      : successMessage
  }

  const getMessage = (
    servedBy?: string | null,
    serviceDate?: string | null,
    serviceStatus?: ServiceStatus | null,
  ): string => {
    const processServer =
      serviceStatus === ServiceStatus.ELECTRONICALLY
        ? 'Rafrænt pósthólf island.is'
        : servedBy

    return [processServer, formatDate(serviceDate, 'dd.MM.y HH:mm')]
      .filter(Boolean)
      .join(', ')
  }

  return (
    <AlertMessage
      type="success"
      title={getTitle(defendant.name)}
      message={getMessage(
        subpoena.servedBy,
        subpoena.serviceDate,
        subpoena.serviceStatus,
      )}
    />
  )
}

const IndictmentOverview: FC = () => {
  const { workingCase, isLoadingWorkingCase, caseNotFound, refreshCase } =
    useContext(FormContext)

  const { user } = useContext(UserContext)
  const { features } = useContext(FeatureContext)
  const { formatMessage } = useIntl()
  const router = useRouter()
  const { appealBanner, appealModals } = useAppealCaseBanner()
  const { createAppealEventLog, isCreatingAppealEventLog } = useAppealCase()
  // The defendant whose verdict appeal the user is about to ask the public
  // prosecution office to withdraw, while the confirmation is open.
  const [requestingWithdrawalFor, setRequestingWithdrawalFor] =
    useState<Defendant>()
  const { acceptVerdict, isAcceptingVerdict } = useVerdict()
  // The defendant whose verdict the user is about to accept, while the
  // confirmation is open.
  const [acceptingVerdictFor, setAcceptingVerdictFor] = useState<Defendant>()
  // Per-defendant statement route for the after-deadline confirm modal
  // (same copy as R-mál / useAppealCaseBanner).
  const [confirmStatementRoute, setConfirmStatementRoute] = useState<string>()
  const {
    appealCaseModals: verdictAppealStatementModals,
    openConfirmStatementAfterDeadline,
  } = useAppealCaseModals({ confirmStatementRoute })
  const caseHasBeenReceivedByCourt = workingCase.state === CaseState.RECEIVED
  const latestDate = workingCase.courtDate ?? workingCase.arraignmentDate
  const caseIsClosed = isCompletedCase(workingCase.state)
  const normalizedUserNationalId = normalizeAndFormatNationalId(
    user?.nationalId,
  )
  const canSeeDefendantVerdictServiceInfo = (defendant: Defendant): boolean =>
    Boolean(
      defendant.defenderNationalId &&
        normalizedUserNationalId.includes(defendant.defenderNationalId),
    ) || isConfirmedAppealDefenderOf(user, defendant)

  const displayGeneratedPDFs = shouldDisplayGeneratedPdfFiles(workingCase, user)

  const canAddFiles =
    !caseIsClosed &&
    workingCase.indictmentDecision !==
      IndictmentDecision.POSTPONING_UNTIL_VERDICT &&
    (isCaseDefendantDefender(user, workingCase) ||
      isCaseCivilClaimantSpokesperson(user, workingCase))

  // Defence users get the same verdict service and appeal information the
  // public prosecution office has, but only on a case that ended in a verdict -
  // there is no verdict timeline to show for a fine or a dismissal. Each
  // defendant's card also waits for the public prosecution office to decide
  // whether that verdict must be served (hasVerdictServiceDecision).
  const displayVerdictTimeline =
    caseIsClosed &&
    workingCase.indictmentRulingDecision === CaseIndictmentRulingDecision.RULING

  const shouldDisplayAppealBanner =
    workingCase.indictmentRulingDecision ===
      CaseIndictmentRulingDecision.DISMISSAL &&
    (workingCase.canBeAppealed ||
      workingCase.hasBeenAppealed ||
      workingCase.appealCase?.appealState === AppealCaseState.COMPLETED ||
      workingCase.appealCase?.appealState === AppealCaseState.WITHDRAWN)

  const handleNavigationTo = useCallback(
    (destination: string) => router.push(`${destination}/${workingCase.id}`),
    [router, workingCase.id],
  )

  const showReopenNotice =
    Boolean(workingCase.reopenReason) && !isCompletedCase(workingCase.state)

  const showVerdictStatusAlerts = Boolean(
    workingCase.defendants?.some(
      (defendant) =>
        canSeeDefendantVerdictServiceInfo(defendant) && defendant.verdict,
    ),
  )

  const showServiceNotices =
    !caseIsClosed &&
    Boolean(
      workingCase.defendants?.some(
        (defendant) =>
          Boolean(defendant.alternativeServiceDescription) ||
          Boolean(
            defendant.subpoenas?.some((subpoena) =>
              isSuccessfulServiceStatus(subpoena.serviceStatus),
            ),
          ),
      ),
    )

  const shouldShowDefenderVerdictTimelineCard = (
    defendant: Defendant,
  ): boolean => {
    if (!defendant.verdict) {
      return false
    }

    const canFileVerdictStatement = canDefenderFileVerdictStatementOf(
      workingCase,
      defendant,
      user,
    )

    if (
      canSeeDefendantVerdictServiceInfo(defendant) &&
      hasVerdictServiceDecision(defendant.verdict)
    ) {
      return true
    }

    // Statement CTA / filed status without a service decision — keep the card
    // after filing so "Greinargerð send" remains visible.
    if (canFileVerdictStatement) {
      return true
    }

    const appeal = workingCase.verdictAppealCase
    if (!isVerdictAppealOpen(appeal)) {
      return false
    }

    // A defender confirmed for the appeal keeps filed-statement status for
    // the defendants they represent; unrelated defence users stay excluded,
    // and a defender who only had the case in the district court is not sent
    // the filing at all.
    if (!canSeeDefendantVerdictServiceInfo(defendant)) {
      return false
    }

    // Landsréttur can record a statement without setting a portal deadline.
    return hasFiledAppealStatement(appeal?.appealEventLogs, {
      defendantId: defendant.id,
    })
  }

  // The civil claimants this user speaks for in the verdict appeal. Their
  // card covers every defendant with a standing appeal, since a civil claim is
  // part of the whole appeal rather than of one defendant's.
  const appealSpokespersonCivilClaimants = getAppealSpokespersonCivilClaimants(
    workingCase,
    user,
  )

  // Whether this defendant's card carries the statement lines and actions of
  // the civil claimants the user speaks for: on every defendant with a
  // standing appeal.
  const hasSpokespersonStatementsOnCard = (defendant: Defendant): boolean =>
    appealSpokespersonCivilClaimants.length > 0 &&
    isStandingVerdictAppellant(
      workingCase.verdictAppealCase?.appealEventLogs,
      defendant.id,
    )

  // A lawyer who is also this defendant's defender gets the defender card,
  // which then carries the claimants' statement lines and actions too.
  const shouldShowSpokespersonVerdictTimelineCard = (
    defendant: Defendant,
  ): boolean =>
    hasSpokespersonStatementsOnCard(defendant) &&
    !shouldShowDefenderVerdictTimelineCard(defendant)

  const showVerdictTimelineCards =
    displayVerdictTimeline &&
    Boolean(
      workingCase.defendants?.some(
        (defendant) =>
          shouldShowDefenderVerdictTimelineCard(defendant) ||
          shouldShowSpokespersonVerdictTimelineCard(defendant),
      ),
    )

  const showTopNotices =
    showReopenNotice ||
    showVerdictStatusAlerts ||
    showVerdictTimelineCards ||
    showServiceNotices

  const getStatementMenuItem = (
    title: string,
    statementHref: string,
    isDeadlineExpired?: boolean | null,
  ): ContextMenuItem => ({
    title,
    onClick: () => {
      if (isDeadlineExpired) {
        setConfirmStatementRoute(statementHref)
        openConfirmStatementAfterDeadline()
        return
      }

      router.push(statementHref)
    },
  })

  // One statement action per civil claimant that may still file. The
  // claimant's statement covers the whole appeal, so the same actions appear
  // on every defendant's card.
  const getSpokespersonVerdictTimelineMenuItems = (
    shouldName: boolean,
  ): ContextMenuItem[] =>
    appealSpokespersonCivilClaimants
      .filter((civilClaimant) =>
        canSpokespersonFileVerdictStatementOf(workingCase, civilClaimant),
      )
      .map((civilClaimant: CivilClaimant) =>
        getStatementMenuItem(
          withCivilClaimantName('Senda greinargerð', civilClaimant, shouldName),
          `${DEFENDER_INDICTMENT_CASE_STATEMENT_ROUTE}/${workingCase.id}?civilClaimantId=${civilClaimant.id}`,
          findAppealStatementDeadline(
            workingCase.verdictAppealCase?.statementDeadlines,
            { civilClaimantId: civilClaimant.id },
          )?.isExpired,
        ),
      )

  // Appeal / accept / the withdrawal request stay behind the service-decision
  // gate. The card can mount earlier for greinargerð, but widening those
  // actions was not in scope. Statement filing is separate.
  const getVerdictTimelineMenuItems = (
    defendant: Defendant,
  ): ContextMenuItem[] => {
    const menuItems: Record<VerdictAppealAction, ContextMenuItem> = {
      APPEAL: {
        title: 'Áfrýja dómi',
        onClick: () =>
          router.push(
            `${DEFENDER_INDICTMENT_CASE_APPEAL_ROUTE}/${workingCase.id}?defendantId=${defendant.id}`,
          ),
      },
      ACCEPT: {
        title: 'Una dómi',
        onClick: () => setAcceptingVerdictFor(defendant),
      },
      REQUEST_WITHDRAWAL: {
        title: 'Beiðni um afturköllun áfrýjunar',
        onClick: () => setRequestingWithdrawalFor(defendant),
      },
    }

    const items: ContextMenuItem[] = []

    if (hasVerdictServiceDecision(defendant.verdict)) {
      items.push(
        ...getVerdictAppealActions(
          workingCase,
          defendant,
          user,
          features.includes(Feature.INDICTMENT_APPEAL),
        ).map((action) => menuItems[action]),
      )
    }

    if (canDefenderFileVerdictStatementOf(workingCase, defendant, user)) {
      const statementHref = `${DEFENDER_INDICTMENT_CASE_STATEMENT_ROUTE}/${workingCase.id}?defendantId=${defendant.id}`
      const statementDeadline = findAppealStatementDeadline(
        workingCase.verdictAppealCase?.statementDeadlines,
        { defendantId: defendant.id },
      )

      items.push(
        getStatementMenuItem(
          'Senda greinargerð',
          statementHref,
          statementDeadline?.isExpired,
        ),
      )
    }

    // A defender who also speaks for civil claimants files their statements
    // from this card. Each is named, so it is not mistaken for the
    // defendant's own.
    if (hasSpokespersonStatementsOnCard(defendant)) {
      items.push(...getSpokespersonVerdictTimelineMenuItems(true))
    }

    return items
  }

  const handleAcceptVerdict = async () => {
    if (!acceptingVerdictFor) {
      return
    }

    const accepted = await acceptVerdict(workingCase.id, acceptingVerdictFor.id)

    if (!accepted) {
      return
    }

    setAcceptingVerdictFor(undefined)
    // The card reads the defendant's position off the verdict, so the whole
    // case is reloaded.
    refreshCase()
  }

  const handleRequestVerdictAppealWithdrawal = async () => {
    const appealCaseId = workingCase.verdictAppealCase?.id

    if (!requestingWithdrawalFor || !appealCaseId) {
      return
    }

    const requested = await createAppealEventLog(
      workingCase.id,
      appealCaseId,
      AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
      { defendantId: requestingWithdrawalFor.id },
    )

    if (!requested) {
      return
    }

    setRequestingWithdrawalFor(undefined)
    // The card reads the request off the appeal's event log, so the whole case
    // is reloaded.
    refreshCase()
  }

  return (
    <>
      {shouldDisplayAppealBanner && appealBanner}
      <PageLayout
        workingCase={workingCase}
        isLoading={isLoadingWorkingCase}
        notFound={caseNotFound}
        isValid={true}
        onNavigationTo={handleNavigationTo}
      >
        <PageHeader
          title={
            caseIsClosed
              ? formatMessage(
                  {
                    id: titles.shared.closedCaseOverview,
                    defaultMessage: titles.shared.closedCaseOverview,
                  },
                  {
                    courtCaseNumber: workingCase.courtCaseNumber,
                  },
                )
              : titles.court.indictments.overview
          }
        />
        <FormContentContainer>
          <PageTitle>{caseIsClosed ? 'Máli lokið' : 'Yfirlit ákæru'}</PageTitle>
          <CourtCaseInfo workingCase={workingCase} />
          <div className={stack({ gap: 5 })}>
            {showTopNotices && (
              <div className={stack({ gap: 2 })}>
                {showReopenNotice && (
                  <AlertMessage
                    title="Mál enduropnað"
                    message={
                      <Text variant="small" whiteSpace="preWrap">
                        {workingCase.reopenReason}
                      </Text>
                    }
                    type="info"
                  />
                )}
                {workingCase.defendants?.map(
                  (defendant) =>
                    canSeeDefendantVerdictServiceInfo(defendant) &&
                    defendant.verdict && (
                      <VerdictStatusAlert
                        key={`${defendant.id}${defendant.verdict.id}`}
                        defendant={defendant}
                        verdict={defendant.verdict}
                      />
                    ),
                )}
                {/* One card per defendant, in defendant order: the defender's
                    card where the user defends them, otherwise the appeal
                    spokesperson's where the defendant's appeal stands. A
                    defender card carries the claimants' statements too. */}
                {displayVerdictTimeline &&
                  workingCase.defendants?.map((defendant) =>
                    shouldShowDefenderVerdictTimelineCard(defendant) ? (
                      <Box
                        key={`${defendant.id}${defendant.verdict?.id}-timeline`}
                        dataTestId="defenderVerdictTimelineCard"
                      >
                        <DefenderVerdictTimelineCard
                          defendant={defendant}
                          verdictAppealCase={workingCase.verdictAppealCase}
                          contextMenuItems={getVerdictTimelineMenuItems(
                            defendant,
                          )}
                          civilClaimants={
                            hasSpokespersonStatementsOnCard(defendant)
                              ? appealSpokespersonCivilClaimants
                              : undefined
                          }
                        />
                      </Box>
                    ) : (
                      shouldShowSpokespersonVerdictTimelineCard(defendant) && (
                        <Box
                          key={`${defendant.id}-spokesperson-timeline`}
                          dataTestId="spokespersonVerdictTimelineCard"
                        >
                          <SpokespersonVerdictTimelineCard
                            defendant={defendant}
                            verdictAppealCase={workingCase.verdictAppealCase}
                            civilClaimants={appealSpokespersonCivilClaimants}
                            contextMenuItems={getSpokespersonVerdictTimelineMenuItems(
                              appealSpokespersonCivilClaimants.length > 1,
                            )}
                          />
                        </Box>
                      )
                    ),
                  )}
                {!caseIsClosed &&
                  workingCase.defendants?.map((defendant) => (
                    <Fragment key={defendant.id}>
                      {defendant.alternativeServiceDescription && (
                        <AlternativeServiceAnnouncement
                          alternativeServiceDescription={
                            defendant.alternativeServiceDescription
                          }
                          defendantName={defendant.name}
                        />
                      )}
                      {defendant.subpoenas
                        ?.filter((subpoena) =>
                          isSuccessfulServiceStatus(subpoena.serviceStatus),
                        )
                        .map((subpoena) => (
                          <ServiceAnnouncement
                            key={`${defendant.id}${subpoena.id}`}
                            defendant={defendant}
                            subpoena={subpoena}
                          />
                        ))}
                    </Fragment>
                  ))}
              </div>
            )}
            <AppealRulingModifiedAlert />
            <RulingModifiedAlert />
            {caseHasBeenReceivedByCourt &&
              workingCase.court &&
              latestDate?.date &&
              workingCase.indictmentDecision !==
                IndictmentDecision.COMPLETING &&
              workingCase.indictmentDecision !==
                IndictmentDecision.REDISTRIBUTING &&
              caseIsClosed === false && (
                <Box component="section">
                  <IndictmentCaseScheduledCard
                    court={workingCase.court}
                    indictmentDecision={workingCase.indictmentDecision}
                    courtDate={latestDate.date}
                    courtRoom={latestDate.location}
                    postponedIndefinitelyExplanation={
                      workingCase.postponedIndefinitelyExplanation
                    }
                    courtSessionType={workingCase.courtSessionType}
                  />
                </Box>
              )}
            <AppealCourtSessionScheduledCard
              verdictAppealCase={workingCase.verdictAppealCase}
            />
            <Box component="section">
              {caseIsClosed ? (
                <InfoCardClosedIndictment
                  displaySentToPrisonAdminDate={Boolean(
                    workingCase.defendants?.some((defendant) =>
                      canSeeDefendantVerdictServiceInfo(defendant),
                    ),
                  )}
                />
              ) : (
                <InfoCardActiveIndictment displayVerdictViewDate />
              )}
            </Box>
            {caseIsClosed &&
              isRulingOrDismissalCase(workingCase.indictmentRulingDecision) && (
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
              )}
            {workingCase.appealCase?.appealState ===
              AppealCaseState.COMPLETED &&
              workingCase.appealCase?.appealConclusion && (
                <Conclusion
                  title="Úrskurðarorð Landsréttar"
                  conclusionText={workingCase.appealCase?.appealConclusion}
                />
              )}
            <VerdictAppealConclusion />
            {displayVerdictTimeline && <VerdictAppealFiles />}
            <AllIndictmentCaseFiles
              displayGeneratedPDFs={displayGeneratedPDFs}
              forceDisplayAdditionalFiles={canAddFiles}
            />
            {canAddFiles && (
              <Box display="flex" justifyContent="flexEnd">
                <Button
                  size="small"
                  icon="add"
                  onClick={() =>
                    router.push(
                      `${DEFENDER_INDICTMENT_CASE_ADD_FILES_ROUTE}/${workingCase.id}`,
                    )
                  }
                >
                  Bæta við gögnum
                </Button>
              </Box>
            )}
            <Box component="section">
              <ZipButton
                caseId={workingCase.id}
                courtCaseNumber={workingCase.courtCaseNumber}
                policeCaseNumbers={workingCase.policeCaseNumbers}
              />
            </Box>
          </div>
        </FormContentContainer>
        <FormContentContainer isFooter>
          <FormFooter previousUrl={getStandardUserDashboardRoute(user)} />
        </FormContentContainer>
        {appealModals}
        {verdictAppealStatementModals}
        <AnimatePresence>
          {acceptingVerdictFor && (
            <Modal
              title="Una dómi"
              text={`Ertu viss um að þú viljir skrá að ${
                acceptingVerdictFor.name ?? 'dómfelldi'
              } unir dómi? Ríkissaksóknari fær tilkynningu.`}
              buttons={[
                {
                  text: 'Hætta við',
                  onClick: () => setAcceptingVerdictFor(undefined),
                  variant: 'ghost',
                },
                { text: 'Já, una dómi', onClick: handleAcceptVerdict },
              ]}
              onClose={() => setAcceptingVerdictFor(undefined)}
              loading={isAcceptingVerdict}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {requestingWithdrawalFor && (
            <Modal
              title={`Viltu senda beiðni um afturköllun fyrir ${
                requestingWithdrawalFor.name ?? 'dómfellda'
              }?`}
              text="Ríkissaksóknari fær tilkynningu um beiðni um afturköllun áfrýjunar."
              buttons={[
                {
                  text: 'Hætta við',
                  onClick: () => setRequestingWithdrawalFor(undefined),
                  variant: 'ghost',
                },
                {
                  text: 'Já, senda',
                  onClick: handleRequestVerdictAppealWithdrawal,
                },
              ]}
              onClose={() => setRequestingWithdrawalFor(undefined)}
              loading={isCreatingAppealEventLog}
            />
          )}
        </AnimatePresence>
      </PageLayout>
    </>
  )
}

export default IndictmentOverview
