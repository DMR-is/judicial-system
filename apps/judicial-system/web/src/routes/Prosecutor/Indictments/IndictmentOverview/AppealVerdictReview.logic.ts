import { formatDate } from '@judicial/judicial-system/formatters'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { ProsecutionSupremeCourtAppealDeadline } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/prosecutionSupremeCourtAppealDeadline.logic'
import { getPublicProsecutorCourtOfAppealsVerdictItems } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/PublicProsecutorCourtOfAppealsVerdictCard.logic'
import type { VerdictTimelineItem } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/VerdictTimelineBody'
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

export interface AppealVerdictReviewCard {
  defendant: Defendant
  items: VerdictTimelineItem[]
}

/**
 * The "Dómur Landsréttar" card of each defendant the prosecutor decides on,
 * with the lines the public prosecution office reads on its own card: the
 * prosecution's deadline, how the verdict is served on the defendant and the
 * stance the defendant took. Here they are only read - the office acts on
 * them from its own page. A defendant with nothing to say gets no card.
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
      items: getPublicProsecutorCourtOfAppealsVerdictItems(
        defendant,
        prosecutionAppealDeadline,
      ),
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
