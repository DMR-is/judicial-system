import type { FC } from 'react'
import { useCallback, useContext, useState } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import {
  Accordion,
  AccordionItem,
  Box,
  Tag,
  Text,
} from '@judicial/island-ui/core'
import { getStandardUserDashboardRoute } from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'
import {
  Feature,
  getSupremeCourtAppealDeadline,
  isCompletedCase,
  isProsecutionUser,
  isRulingOrDismissalCase,
  isVerdictAppealPastReview,
} from '@judicial/judicial-system/types'
import { titles } from '@judicial/judicial-system-web/messages'
import {
  AllIndictmentCaseFiles,
  AppealCaseFilesOverview,
  AppealCourtSessionScheduledCard,
  AppealRulingModifiedAlert,
  BlueBox,
  Conclusion,
  CourtCaseInfo,
  DuplicateIndictmentModal,
  FeatureContext,
  FormContentContainer,
  FormContext,
  FormFooter,
  IndictmentCaseScheduledCard,
  InfoCardActiveIndictment,
  InfoCardClosedIndictment,
  PageHeader,
  PageLayout,
  PageTitle,
  RulingModifiedAlert,
  SectionHeading,
  ServiceStatusBanner,
  UserContext,
  VerdictAppealConclusion,
  VerdictAppealFiles,
} from '@judicial/judicial-system-web/src/components'
import { getCourtOfAppealsVerdictEyebrow } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/PublicProsecutorCourtOfAppealsVerdictCard.logic'
import ReviewerVerdictTimelineCard from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/ReviewerVerdictTimelineCard'
import VerdictTimelineBody from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/VerdictTimelineBody'
import InputPenalties from '@judicial/judicial-system-web/src/components/Inputs/InputPenalties'
import { LawyerRegistryContext } from '@judicial/judicial-system-web/src/components/LawyerRegistryProvider/LawyerRegistryProvider'
import {
  getAppealSummonsServiceBanners,
  isVerdictAppealFollower,
} from '@judicial/judicial-system-web/src/components/VerdictAppealFiles/VerdictAppealFiles.logic'
import VerdictStatusAlert from '@judicial/judicial-system-web/src/components/VerdictStatusAlert/VerdictStatusAlert'
import {
  AppealCaseState,
  CaseIndictmentRulingDecision,
  CaseState,
  IndictmentDecision,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { ReviewDecision } from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/ReviewDecision/ReviewDecision'
import type { ReviewDecisions } from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/ReviewDecision/ReviewDecision.logic'
import {
  getChangedReviewDecisions,
  getDefendantsOpenToReview,
} from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/ReviewDecision/ReviewDecision.logic'
import { ReviewDecisionModal } from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/ReviewDecision/ReviewDecisionModal'
import type { ModalId } from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/utils'
import {
  CONFIRM_APPEAL_VERDICT_DECISION,
  CONFIRM_PROSECUTOR_DECISION,
  DUPLICATE_INDICTMENT,
  isConfirmAppealVerdictDecisionModal,
  isConfirmProsecutorDecisionModal,
  isDuplicateIndictmentModal,
} from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/utils'
import { getAppealVerdictServiceBanners } from '@judicial/judicial-system-web/src/routes/PublicProsecutor/Indictments/Overview/AppealVerdictServiceRequirement.logic'
import { useAppealCaseBanner } from '@judicial/judicial-system-web/src/utils/hooks'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'

import type { AppealVerdictReviewDecisions } from './AppealVerdictReview.logic'
import {
  getAppealVerdictReviewCards,
  getAppealVerdictReviewDeadlineText,
  getAppealVerdictReviewDecisions,
  getAppealVerdictReviewHeading,
  getAppealVerdictTitle,
  getChangedAppealVerdictReviewDecisions,
  getDefendantsKeepingDistrictCourtVerdict,
  getDefendantsRequiringAppealVerdictReview,
  isAppealVerdictReader,
  isAppealVerdictReviewer,
  isAppealVerdictReviewMissing,
  wasAppealVerdictReviewed,
} from './AppealVerdictReview.logic'
import { AppealVerdictReviewDecision } from './AppealVerdictReviewDecision'
import { AppealVerdictReviewDecisionModal } from './AppealVerdictReviewDecisionModal'
import { strings } from './IndictmentOverview.strings'

const IndictmentOverview: FC = () => {
  const { user } = useContext(UserContext)
  const { features, isLoading: isLoadingFeatures } = useContext(FeatureContext)
  const { lawyers } = useContext(LawyerRegistryContext)
  const { workingCase, isLoadingWorkingCase, caseNotFound } =
    useContext(FormContext)

  const { formatMessage } = useIntl()
  const router = useRouter()

  const caseHasBeenReceivedByCourt = workingCase.state === CaseState.RECEIVED
  const latestDate = workingCase.courtDate ?? workingCase.arraignmentDate
  const caseIsClosed = isCompletedCase(workingCase.state)

  // The case is back from the court of appeals and this user is a prosecutor
  // at the public prosecutor's office. The page is then about that court's
  // verdict: what it shows of the district court round - the service of its
  // verdict, the reviewer's card and decision, the penalties note - steps
  // aside for the defendants the court of appeals verdict counts for, also
  // when this user reviewed the district court verdict. For a co-defendant
  // the appeal did not concern the district court round goes on, and its
  // reviewer still has their card and decision - see
  // defendantsRequiringReview.
  const isAppealVerdictReaderOfClosedCase =
    caseIsClosed && isAppealVerdictReader(workingCase, user)

  const isShowingAppealVerdict =
    isAppealVerdictReaderOfClosedCase &&
    features.includes(Feature.INDICTMENT_APPEAL)

  // Of those prosecutors, the one who argued the appeal also decides on the
  // verdict. Everyone else reads the same page without the decision.
  const isReviewingAppealVerdict =
    isShowingAppealVerdict && isAppealVerdictReviewer(workingCase, user)

  // A prosecutor at the public prosecutor's office follows a verdict appeal
  // on this page from the moment it is made. Until the court of appeals has
  // ruled, the page is the district court round, as every such prosecutor
  // reads it, with the appeal's own progress added to it.
  const isVerdictAppealFollowerOfClosedCase =
    caseIsClosed && isVerdictAppealFollower(workingCase, user)

  const isFollowingVerdictAppeal =
    isVerdictAppealFollowerOfClosedCase &&
    !isShowingAppealVerdict &&
    features.includes(Feature.INDICTMENT_APPEAL)

  // Until the features are known the page cannot tell which round this user
  // is here for, and "not loaded yet" reads as hidden. Rather than show the
  // district court round and then replace it, the page waits.
  const isWaitingForFeatures =
    isLoadingFeatures && isVerdictAppealFollowerOfClosedCase

  // Defendants whose indictment was cancelled or dismissed (completed for some)
  // do not receive a verdict, so no review decision is required for them.
  //
  // Once the page is about the court of appeals verdict, neither is one
  // required for the defendants that verdict counts for: the district court
  // round is over for them. It goes on for a co-defendant the appeal did not
  // concern, and those are the ones left.
  const defendantsRequiringReview = getDefendantsKeepingDistrictCourtVerdict(
    workingCase.defendants,
    isShowingAppealVerdict ? workingCase.verdictAppealCase : undefined,
  )

  const shouldDisplayReviewDecision =
    caseIsClosed &&
    workingCase.indictmentReviewer?.id === user?.id &&
    (!isShowingAppealVerdict || defendantsRequiringReview.length > 0)

  // While the appeal is under way the verdict cards are read by everyone
  // following it; only the decision under them is the reviewer's. Once the
  // page is about the court of appeals verdict they are the reviewer's alone,
  // for the co-defendants still in the district court round.
  const shouldDisplayVerdictTimelineCards =
    shouldDisplayReviewDecision || isFollowingVerdictAppeal

  const isFine =
    workingCase.indictmentRulingDecision === CaseIndictmentRulingDecision.FINE

  const isRuling =
    workingCase.indictmentRulingDecision === CaseIndictmentRulingDecision.RULING

  const indictmentAppealDeadlineIsInThePast =
    workingCase.indictmentVerdictAppealDeadlineExpired ?? false

  // Once the appeal has moved past the reviewer - received by the court of
  // appeals, and completed after it - the prosecution can no longer appeal,
  // and the decision that made the appeal is no longer the reviewer's to
  // change. The backend refuses both; this keeps the page from offering what
  // would be refused.
  //
  // The decision is locked for the defendants the appeal concerns only. A
  // co-defendant is still decided on, with accepting the verdict as the one
  // choice left - so one already accepted is settled too.
  const isPastVerdictAppealReview = isVerdictAppealPastReview(
    workingCase.verdictAppealCase,
  )

  // The decisions the page loaded with, kept to tell which of them change and
  // which of them a co-defendant is settled by. Kept with the case they belong
  // to, and set while rendering, like the decisions on the court of appeals
  // verdict below: a first paint against no decisions would offer a change to
  // a co-defendant who is already settled.
  const [loadedReviewDecisions, setLoadedReviewDecisions] = useState<{
    caseId: string
    decisions: ReviewDecisions
  }>()

  const originalReviewDecisions: ReviewDecisions =
    loadedReviewDecisions?.caseId === workingCase.id
      ? loadedReviewDecisions.decisions
      : {}

  if (
    loadedReviewDecisions?.caseId !== workingCase.id &&
    workingCase.defendants?.length
  ) {
    setLoadedReviewDecisions({
      caseId: workingCase.id,
      decisions: Object.fromEntries(
        workingCase.defendants.map((defendant) => [
          defendant.id,
          defendant.indictmentReviewDecision,
        ]),
      ),
    })
  }

  const defendantsOpenToReview = getDefendantsOpenToReview(
    defendantsRequiringReview,
    workingCase.verdictAppealCase,
    originalReviewDecisions,
  )

  const isEveryReviewDecisionLocked = defendantsOpenToReview.length === 0

  // A locked defendant can be left without a decision - the defence can
  // appeal before the reviewer decides - and must not hold up the others.
  const isReviewMissing = defendantsOpenToReview.some(
    (defendant) => !defendant.indictmentReviewDecision,
  )

  const defendantsRequiringAppealVerdictReview =
    getDefendantsRequiringAppealVerdictReview(
      workingCase.defendants,
      workingCase.verdictAppealCase,
    )

  // The decisions the page loaded with, kept to tell which of them change.
  // Kept with the case they belong to: the page can stay mounted while the
  // case changes, and another case's decisions must not pass for this one's.
  const [
    loadedAppealVerdictReviewDecisions,
    setLoadedAppealVerdictReviewDecisions,
  ] = useState<{ caseId: string; decisions: AppealVerdictReviewDecisions }>()

  const originalAppealVerdictReviewDecisions =
    loadedAppealVerdictReviewDecisions?.caseId === workingCase.id
      ? loadedAppealVerdictReviewDecisions.decisions
      : undefined

  // Set while rendering, not in an effect: React renders again before it
  // paints, so the page never shows a comparison against no decisions at all,
  // which would offer to finish a review that is already finished.
  if (!originalAppealVerdictReviewDecisions && workingCase.defendants?.length) {
    setLoadedAppealVerdictReviewDecisions({
      caseId: workingCase.id,
      decisions: getAppealVerdictReviewDecisions(workingCase.defendants),
    })
  }

  // Confirming saves only the decisions that changed since the page loaded.
  const changedAppealVerdictReviewDecisions =
    getChangedAppealVerdictReviewDecisions(
      defendantsRequiringAppealVerdictReview,
      originalAppealVerdictReviewDecisions ?? {},
    )

  const appealRulingType = workingCase.verdictAppealCase?.appealRulingType

  const prosecutionSupremeCourtAppealDeadline = getSupremeCourtAppealDeadline({
    appealRulingDate: workingCase.verdictAppealCase?.appealRulingDate,
    appealRulingType,
  })

  const appealVerdictReviewCards = getAppealVerdictReviewCards(
    defendantsRequiringAppealVerdictReview,
    prosecutionSupremeCourtAppealDeadline?.deadlineDate,
    appealRulingType,
  )

  // Where the service of the court of appeals verdict stands, as the public
  // prosecution office's overview reports it, in this page's own words for
  // the time the verdict was sent.
  const appealVerdictServiceBanners = isShowingAppealVerdict
    ? getAppealVerdictServiceBanners(defendantsRequiringAppealVerdictReview, {
        sentToServiceText: 'Sent í birtingu',
        lawyers,
      })
    : []

  // Where the service of the appeal summons stands while the appeal is under
  // way, as the public prosecution office's overview reports it.
  const appealSummonsServiceBanners = isFollowingVerdictAppeal
    ? getAppealSummonsServiceBanners(workingCase, lawyers)
    : []

  const appealVerdictTitle = getAppealVerdictTitle(appealRulingType)

  const appealVerdictReviewDeadlineText = getAppealVerdictReviewDeadlineText(
    prosecutionSupremeCourtAppealDeadline,
    appealRulingType,
  )

  const [modalVisible, setModalVisible] = useState<ModalId | undefined>()

  // A revoked indictment (withdrawn by the prosecution or cancelled by the
  // court) can be copied into a new draft case by the prosecution
  const canDuplicateIndictment =
    isProsecutionUser(user) &&
    caseIsClosed &&
    (workingCase.indictmentRulingDecision ===
      CaseIndictmentRulingDecision.WITHDRAWAL ||
      workingCase.indictmentRulingDecision ===
        CaseIndictmentRulingDecision.CANCELLATION)

  const { appealBanner, appealModals } = useAppealCaseBanner()

  const shouldDisplayAppealBanner =
    workingCase.indictmentRulingDecision ===
      CaseIndictmentRulingDecision.DISMISSAL &&
    (workingCase.canBeAppealed ||
      workingCase.hasBeenAppealed ||
      workingCase.appealCase?.appealState === AppealCaseState.COMPLETED ||
      workingCase.appealCase?.appealState === AppealCaseState.WITHDRAWN)

  // Confirming saves only the decisions that changed since the page loaded.
  const changedReviewDecisions = getChangedReviewDecisions(
    defendantsRequiringReview,
    originalReviewDecisions,
  )
  const hasReviewDecisionChanged = changedReviewDecisions.length > 0

  // What the footer offers. The court of appeals verdict is decided on where
  // it counts for a defendant; a completed appeal every appellant withdrew
  // from first leaves nobody. The district court verdict is decided on while
  // a defendant's decision is still the reviewer's to change.
  const isOfferingAppealVerdictReview =
    isReviewingAppealVerdict &&
    defendantsRequiringAppealVerdictReview.length > 0
  const isOfferingReview =
    shouldDisplayReviewDecision && !isEveryReviewDecisionLocked

  const handleNavigationTo = useCallback(
    (destination: string) => router.push(`${destination}/${workingCase.id}`),
    [router, workingCase.id],
  )

  return (
    <>
      {shouldDisplayAppealBanner && appealBanner}
      <PageLayout
        workingCase={workingCase}
        isLoading={isLoadingWorkingCase || isWaitingForFeatures}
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
          {isShowingAppealVerdict ? (
            // The page is about the court of appeals verdict, and says so
            // twice: in the heading and in the tag beside it.
            <Box
              display="flex"
              justifyContent="spaceBetween"
              alignItems="flexStart"
              columnGap={2}
            >
              <PageTitle>{appealVerdictTitle}</PageTitle>
              <Tag variant="darkerBlue" outlined disabled>
                {appealVerdictTitle}
              </Tag>
            </Box>
          ) : (
            <PageTitle>
              {caseIsClosed ? strings.completedTitle : strings.inProgressTitle}
            </PageTitle>
          )}
          <CourtCaseInfo
            workingCase={workingCase}
            // The page is about the court of appeals verdict once that court
            // has ruled, so that is the verdict the heading dates.
            courtOfAppealsVerdictDate={
              isShowingAppealVerdict
                ? workingCase.verdictAppealCase?.appealRulingDate
                : undefined
            }
          />
          {workingCase.defendants?.map(
            (defendant) =>
              !isShowingAppealVerdict &&
              defendant.verdict && (
                <Box
                  key={`${defendant.id}${defendant.verdict.id}`}
                  marginBottom={2}
                >
                  <VerdictStatusAlert
                    defendant={defendant}
                    verdict={defendant.verdict}
                  />
                </Box>
              ),
          )}
          {[...appealSummonsServiceBanners, ...appealVerdictServiceBanners].map(
            ({ key, ...banner }) => (
              <Box key={key} marginBottom={2}>
                <ServiceStatusBanner {...banner} />
              </Box>
            ),
          )}
          <div className={stack({ gap: 5 })}>
            <AppealRulingModifiedAlert />
            <RulingModifiedAlert />
            {caseHasBeenReceivedByCourt &&
              workingCase.court &&
              latestDate?.date &&
              workingCase.indictmentDecision !==
                IndictmentDecision.COMPLETING &&
              workingCase.indictmentDecision !==
                IndictmentDecision.REDISTRIBUTING && (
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
            {shouldDisplayVerdictTimelineCards && isRuling && (
              <div className={stack({ gap: 2 })}>
                {defendantsRequiringReview.map((defendant) => (
                  <ReviewerVerdictTimelineCard
                    key={`${defendant.id}_verdict_timeline`}
                    defendant={defendant}
                    verdictAppealCase={workingCase.verdictAppealCase}
                    indictmentAppealDeadline={
                      workingCase.indictmentAppealDeadline
                    }
                  />
                ))}
              </div>
            )}
            {isShowingAppealVerdict && appealVerdictReviewCards.length > 0 && (
              <div className={stack({ gap: 2 })}>
                {appealVerdictReviewCards.map(({ defendant, items }) => (
                  <BlueBox key={`${defendant.id}_appeal_verdict`}>
                    <SectionHeading
                      title={defendant.name ?? ''}
                      heading="h4"
                      variant="h4"
                      marginBottom={2}
                    />
                    <VerdictTimelineBody
                      eyebrow={getCourtOfAppealsVerdictEyebrow(
                        appealRulingType,
                      )}
                      items={items}
                    />
                  </BlueBox>
                ))}
              </div>
            )}
            <Box component="section">
              {caseIsClosed ? (
                <InfoCardClosedIndictment
                  // The card describes one appeal, and left to choose it takes
                  // a ruling appeal on the case before the verdict appeal. The
                  // page is about the verdict appeal once its verdict is in.
                  appealCase={
                    isShowingAppealVerdict
                      ? workingCase.verdictAppealCase
                      : undefined
                  }
                  displayAppealExpirationInfo={
                    // The defendant's deadline on the district court verdict
                    // is part of the round that steps aside.
                    !isShowingAppealVerdict &&
                    workingCase.indictmentRulingDecision ===
                      CaseIndictmentRulingDecision.RULING &&
                    (user?.role === UserRole.DEFENDER ||
                      workingCase.indictmentReviewer?.id === user?.id)
                  }
                  // The service of the district court verdict, the day the
                  // indictment was issued and the appeal's outcome are not
                  // part of this round: the court of appeals verdict has a
                  // card of its own above, with its service on it.
                  displayVerdictViewDate={!isShowingAppealVerdict}
                  displayIndictmentCreated={!isShowingAppealVerdict}
                  displayVerdictAppealOutcome={!isShowingAppealVerdict}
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
            {isShowingAppealVerdict ? (
              <>
                <VerdictAppealFiles />
                <AppealCaseFilesOverview />
                <Accordion dividerOnTop={false}>
                  <AccordionItem
                    id="districtCourtCaseFiles"
                    labelVariant="h3"
                    label="Skjöl héraðsdóms"
                  >
                    <div className={stack({ gap: 5 })}>
                      <AllIndictmentCaseFiles hideAppealCaseFiles />
                    </div>
                  </AccordionItem>
                </Accordion>
                {isOfferingAppealVerdictReview && (
                  <section>
                    <SectionHeading
                      title={getAppealVerdictReviewHeading(appealRulingType)}
                      description={
                        appealVerdictReviewDeadlineText && (
                          <Text variant="eyebrow" as="span">
                            {appealVerdictReviewDeadlineText}
                          </Text>
                        )
                      }
                    />
                    <div className={stack({ gap: 3 })}>
                      {defendantsRequiringAppealVerdictReview.map(
                        (defendant) => (
                          <BlueBox
                            key={`${defendant.id}_appeal_verdict_review`}
                          >
                            <SectionHeading
                              title={defendant.name ?? ''}
                              variant="h4"
                              marginBottom={2}
                              required
                            />
                            <AppealVerdictReviewDecision
                              caseId={workingCase.id}
                              defendant={defendant}
                              appealRulingType={appealRulingType}
                            />
                          </BlueBox>
                        ),
                      )}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <>
                {isFollowingVerdictAppeal && <VerdictAppealFiles />}
                <AllIndictmentCaseFiles />
                <Box component="section">
                  <InputPenalties />
                </Box>
              </>
            )}
            {shouldDisplayReviewDecision && (
              <section>
                <SectionHeading
                  title={`Ákvörðun um ${isFine ? 'kæru' : 'áfrýjun'}${
                    // Beside the decision on the court of appeals verdict,
                    // which has the same heading.
                    isOfferingAppealVerdictReview ? ' héraðsdóms' : ''
                  }`}
                  description={
                    <Text variant="eyebrow" as="span">
                      {`Frestur til að ${
                        isFine ? 'kæra viðurlagaákvörðun' : 'áfrýja dómi'
                      } ${
                        indictmentAppealDeadlineIsInThePast ? 'rann' : 'rennur'
                      } út ${formatDate(workingCase.indictmentAppealDeadline)}`}
                    </Text>
                  }
                />
                <div className={stack({ gap: 3 })}>
                  {defendantsRequiringReview.map((defendant) => (
                    <BlueBox key={`${defendant.id}_review_decision`}>
                      <SectionHeading
                        title={defendant.name ?? ''}
                        variant="h4"
                        marginBottom={2}
                        required
                      />
                      <ReviewDecision
                        caseId={workingCase.id}
                        defendant={defendant}
                        isFine={isFine}
                        disabled={!defendantsOpenToReview.includes(defendant)}
                        isAppealDisabled={isPastVerdictAppealReview}
                      />
                    </BlueBox>
                  ))}
                </div>
              </section>
            )}
          </div>
        </FormContentContainer>
        <FormContentContainer isFooter>
          <FormFooter
            previousUrl={getStandardUserDashboardRoute(user)}
            actions={[
              // The decision on the court of appeals verdict, for the
              // prosecutor who argued the appeal.
              ...(isOfferingAppealVerdictReview
                ? [
                    {
                      text: wasAppealVerdictReviewed(
                        defendantsRequiringAppealVerdictReview,
                        originalAppealVerdictReviewDecisions ?? {},
                      )
                        ? 'Breyta ákvörðun'
                        : 'Ljúka yfirlestri',
                      onClick: () =>
                        setModalVisible(CONFIRM_APPEAL_VERDICT_DECISION),
                      disabled:
                        isAppealVerdictReviewMissing(
                          defendantsRequiringAppealVerdictReview,
                        ) || changedAppealVerdictReviewDecisions.length === 0,
                      testId: 'continueButton',
                    },
                  ]
                : []),
              // The decision on the district court verdict, for its
              // reviewer - or the copy of a revoked indictment. A reviewer
              // who also argued the appeal can have both decisions to make on
              // one case, and the second is then named for its verdict.
              ...(canDuplicateIndictment || isOfferingReview
                ? [
                    {
                      text: canDuplicateIndictment
                        ? 'Afrita mál í drög'
                        : `${
                            workingCase.indictmentReviewedDate
                              ? 'Breyta ákvörðun'
                              : 'Ljúka yfirlestri'
                          }${
                            isOfferingAppealVerdictReview ? ' héraðsdóms' : ''
                          }`,
                      onClick: () =>
                        setModalVisible(
                          canDuplicateIndictment
                            ? DUPLICATE_INDICTMENT
                            : CONFIRM_PROSECUTOR_DECISION,
                        ),
                      disabled:
                        !canDuplicateIndictment &&
                        (isReviewMissing || !hasReviewDecisionChanged),
                      testId: isOfferingAppealVerdictReview
                        ? 'reviewDistrictCourtVerdictButton'
                        : 'continueButton',
                    },
                  ]
                : []),
            ]}
          />
        </FormContentContainer>
        {appealModals}
        {isConfirmAppealVerdictDecisionModal(modalVisible) && (
          <AppealVerdictReviewDecisionModal
            caseId={workingCase.id}
            changedDefendants={changedAppealVerdictReviewDecisions}
            appealRulingType={appealRulingType}
            onClose={() => setModalVisible(undefined)}
            onConfirmed={() => router.push(getStandardUserDashboardRoute(user))}
          />
        )}
        {isConfirmProsecutorDecisionModal(modalVisible) && (
          <ReviewDecisionModal
            caseId={workingCase.id}
            changedDefendants={changedReviewDecisions}
            isFine={isFine}
            indictmentAppealDeadline={workingCase.indictmentAppealDeadline}
            onClose={() => setModalVisible(undefined)}
            onConfirmed={() => router.push(getStandardUserDashboardRoute(user))}
          />
        )}
        {isDuplicateIndictmentModal(modalVisible) && (
          <DuplicateIndictmentModal
            onClose={() => setModalVisible(undefined)}
          />
        )}
      </PageLayout>
    </>
  )
}

export default IndictmentOverview
