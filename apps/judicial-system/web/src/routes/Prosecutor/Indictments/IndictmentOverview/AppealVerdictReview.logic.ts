import { formatDate } from '@judicial/judicial-system/formatters'
import { isPublicProsecutionUser } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { ProsecutionSupremeCourtAppealDeadline } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/prosecutionSupremeCourtAppealDeadline.logic'
import { getPublicProsecutorCourtOfAppealsVerdictItems } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/PublicProsecutorCourtOfAppealsVerdictCard.logic'
import type { VerdictTimelineItem } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/VerdictTimelineBody'
import { hasStandingVerdictAppeal } from '@judicial/judicial-system-web/src/components/VerdictAppealFiles/VerdictAppealFiles.logic'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealVerdictReviewDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'

export type AppealVerdictReviewDecisions = Record<
  string,
  AppealVerdictReviewDecision | null | undefined
>

/**
 * Whether this user is the one to decide on the court of appeals verdict: the
 * prosecutor who argued the appeal, from the moment the court completes the
 * verdict appeal, which is when it releases the outcome. The backend refuses
 * the decision from anyone else; this keeps the page from offering it.
 */
export const isAppealVerdictReviewer = (
  workingCase: Pick<WorkingCase, 'appealProsecutor' | 'verdictAppealCase'>,
  user: Pick<User, 'id'> | undefined,
): boolean =>
  Boolean(
    user?.id &&
      workingCase.appealProsecutor?.id === user.id &&
      workingCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED,
  )

/**
 * Whether this user follows the verdict appeal on this page: a prosecutor at
 * the public prosecutor's office, for as long as a verdict appeal stands. Such
 * prosecutors never get the office's own page; they follow the appeal here,
 * from the moment it is made to the court of appeals verdict and beyond.
 */
export const isVerdictAppealFollower = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  user: Parameters<typeof isPublicProsecutionUser>[0],
): boolean =>
  isPublicProsecutionUser(user) &&
  hasStandingVerdictAppeal(workingCase.verdictAppealCase)

/**
 * Whether this user reads the case as the court of appeals round: a prosecutor
 * at the public prosecutor's office, from the moment the court completes the
 * verdict appeal. Every such prosecutor sees that round as the one who argued
 * the appeal does; only the deciding is left to them (isAppealVerdictReviewer).
 */
export const isAppealVerdictReader = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  user: Parameters<typeof isPublicProsecutionUser>[0],
): boolean =>
  isPublicProsecutionUser(user) &&
  workingCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED

// Defendants whose indictment was cancelled or dismissed (completed for some)
// received no verdict, so there is nothing to decide on for them.
export const getDefendantsRequiringAppealVerdictReview = (
  defendants: Defendant[] | null | undefined,
): Defendant[] =>
  (defendants ?? []).filter(
    (defendant) => !defendant.indictmentCancelledOrDismissedState,
  )

export const getAppealVerdictReviewDecisions = (
  defendants: Defendant[],
): AppealVerdictReviewDecisions =>
  Object.fromEntries(
    defendants.map((defendant) => [
      defendant.id,
      defendant.appealVerdictReviewDecision,
    ]),
  )

// The defendants whose decision differs from the one the page loaded with.
// Confirming saves these and no others: a decision that did not change is not
// an act of review.
export const getChangedAppealVerdictReviewDecisions = (
  defendants: Defendant[],
  originalDecisions: AppealVerdictReviewDecisions,
): Defendant[] =>
  defendants.filter(
    (defendant) =>
      defendant.appealVerdictReviewDecision !== undefined &&
      defendant.appealVerdictReviewDecision !== null &&
      defendant.appealVerdictReviewDecision !== originalDecisions[defendant.id],
  )

export const isAppealVerdictReviewMissing = (defendants: Defendant[]) =>
  defendants.some((defendant) => !defendant.appealVerdictReviewDecision)

// Every defendant had a decision when the page loaded, so confirming changes a
// review that was already finished.
export const wasAppealVerdictReviewed = (
  defendants: Defendant[],
  originalDecisions: AppealVerdictReviewDecisions,
) =>
  defendants.length > 0 &&
  defendants.every((defendant) => Boolean(originalDecisions[defendant.id]))

// The decision in the words of the radio the prosecutor picked, which is also
// how the confirmation spells it out.
export const getAppealVerdictReviewDecisionLabel = (
  decision: AppealVerdictReviewDecision,
): string =>
  decision === AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL
    ? 'Áfrýjunarleyfi til Hæstaréttar'
    : 'Una Landsréttardómi'

/**
 * The lines of one defendant's "Dómur Landsréttar" card.
 *
 * They come from the public prosecution office's list, read in three parts so
 * that this page can order them without knowing how any line is worded: the
 * service decision, the prosecution's deadline, then the rest. The prosecutor
 * is deciding whether to take the verdict further, and what is to happen to
 * the verdict is read before the time left to act on it.
 *
 * Only the court of appeals verdict's own record is handed over. What the
 * office did about enforcement stays off this card: every defendant with a
 * verdict gets one here, and for a defendant who did not appeal, enforcement
 * is that of the district court verdict.
 */
const getAppealVerdictReviewItems = (
  defendant: Pick<Defendant, 'appealVerdicts'>,
  prosecutionAppealDeadline: Date | undefined,
): VerdictTimelineItem[] => {
  const verdictRecord = { appealVerdicts: defendant.appealVerdicts }
  const deadline = getPublicProsecutorCourtOfAppealsVerdictItems(
    {},
    prosecutionAppealDeadline,
  )
  const withServiceDecision = getPublicProsecutorCourtOfAppealsVerdictItems(
    verdictRecord,
    undefined,
  )
  const rest = getPublicProsecutorCourtOfAppealsVerdictItems(
    verdictRecord,
    undefined,
    false,
  )
  // The office lists the service decision ahead of what follows it.
  const serviceDecision = withServiceDecision.slice(
    0,
    withServiceDecision.length - rest.length,
  )

  return [...serviceDecision, ...deadline, ...rest]
}

export interface AppealVerdictReviewCard {
  defendant: Defendant
  items: VerdictTimelineItem[]
}

/**
 * The "Dómur Landsréttar" card of each defendant the prosecutor decides on.
 * The lines are only read here - the office acts on them from its own page.
 * A defendant with nothing to say gets no card.
 *
 * The service decision is for the public prosecution office and its
 * prosecutors. The appeal prosecutor is always one of them - the backend
 * accepts no one else in that role - so it is shown without asking who reads.
 */
export const getAppealVerdictReviewCards = (
  defendants: Defendant[],
  prosecutionAppealDeadline: Date | undefined,
): AppealVerdictReviewCard[] =>
  defendants
    .map((defendant) => ({
      defendant,
      items: getAppealVerdictReviewItems(defendant, prosecutionAppealDeadline),
    }))
    .filter(({ items }) => items.length > 0)

// The line under the decision's heading, in the words of the district court
// round. Without a verdict date there is no deadline, and so no line.
export const getAppealVerdictReviewDeadlineText = (
  deadline: ProsecutionSupremeCourtAppealDeadline | undefined,
): string | undefined =>
  deadline
    ? `Frestur til að áfrýja dómi ${
        deadline.isDeadlineExpired ? 'rann' : 'rennur'
      } út ${formatDate(deadline.deadlineDate)}`
    : undefined
