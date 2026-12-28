import { formatDate } from '@judicial/judicial-system/formatters'
import {
  type InstitutionUser,
  isAppealVerdictInEffect,
  isPublicProsecutionUser,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  getPublicProsecutorCourtOfAppealsVerdictItems,
  isCourtOfAppealsRuling,
} from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/PublicProsecutorCourtOfAppealsVerdictCard.logic'
import type { VerdictTimelineItem } from '@judicial/judicial-system-web/src/components/Cards/VerdictTimelineCard/VerdictTimelineBody'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealRulingType,
  AppealVerdictReviewDecision,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { appealRulingTypeLabels } from '@judicial/judicial-system-web/src/routes/CourtOfAppeal/VerdictAppealStatus/RegisterConclusion.logic'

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
 * Whether this user reads the case as the court of appeals round: a prosecutor
 * at the public prosecutor's office, from the moment the court completes the
 * verdict appeal. Every such prosecutor sees that round as the one who argued
 * the appeal does; only the deciding is left to them (isAppealVerdictReviewer).
 */
export const isAppealVerdictReader = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  user: InstitutionUser | undefined,
): boolean =>
  isPublicProsecutionUser(user) &&
  workingCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED

// The defendants the court of appeals verdict is decided on: those the verdict
// appeal concerned, who are the ones that verdict counts for - see
// isAppealVerdictInEffect. A co-defendant who neither appealed nor was
// appealed against keeps the district court verdict; the backend refuses a
// decision on a court of appeals verdict they do not have.
//
// Defendants whose indictment was cancelled or dismissed (completed for some)
// received no verdict, so there is nothing to decide on for them either.
export const getDefendantsRequiringAppealVerdictReview = (
  defendants: Defendant[] | null | undefined,
  verdictAppealCase: WorkingCase['verdictAppealCase'],
): Defendant[] =>
  (defendants ?? []).filter(
    (defendant) =>
      !defendant.indictmentCancelledOrDismissedState &&
      isAppealVerdictInEffect(verdictAppealCase, defendant.id),
  )

// The other defendants with a verdict: the ones still in the district court
// round once the court of appeals has ruled for the rest. The review of the
// district court verdict goes on for them as if the case had not been
// appealed, save that the prosecution can no longer appeal regarding them.
export const getDefendantsKeepingDistrictCourtVerdict = (
  defendants: Defendant[] | null | undefined,
  verdictAppealCase: WorkingCase['verdictAppealCase'],
): Defendant[] =>
  (defendants ?? []).filter(
    (defendant) =>
      !defendant.indictmentCancelledOrDismissedState &&
      !isAppealVerdictInEffect(verdictAppealCase, defendant.id),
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

// The decision in words. The long form is the radio the prosecutor picked and
// the confirmation; the short form is for a block already headed by the Court
// of Appeals' verdict, where naming the court again is noise.
//
// The two decisions are the same whatever the court issued, and are worded by
// it: a judgment is taken to the Supreme Court by asking for leave to appeal,
// a ruling by appealing it (kæra), as a district court penalty decision is.
export const getAppealVerdictReviewDecisionLabel = (
  decision: AppealVerdictReviewDecision,
  appealRulingType: AppealRulingType | null | undefined,
  form: 'long' | 'short' = 'long',
): string => {
  const isLeaveToAppeal =
    decision === AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL

  if (isCourtOfAppealsRuling(appealRulingType)) {
    return isLeaveToAppeal ? 'Kæra til Hæstaréttar' : 'Una úrskurði'
  }

  return isLeaveToAppeal
    ? 'Áfrýjunarleyfi til Hæstaréttar'
    : form === 'short'
    ? 'Una dómi'
    : 'Una Landsréttardómi'
}

// The heading over the decisions, by what there is to decide on.
export const getAppealVerdictReviewHeading = (
  appealRulingType: AppealRulingType | null | undefined,
): string =>
  isCourtOfAppealsRuling(appealRulingType)
    ? 'Ákvörðun um kæru'
    : 'Ákvörðun um áfrýjun'

/**
 * The lines of one defendant's card on what the Court of Appeals issued.
 *
 * They come from the public prosecution office's list, read in three parts so
 * that this page can order them without knowing how any line is worded: the
 * service decision, the prosecution's deadline, then the rest. The prosecutor
 * is deciding whether to take the verdict further, and what is to happen to
 * the verdict is read before the time left to act on it.
 *
 * Only the court of appeals verdict's own record is handed over. What the
 * office did about enforcement stays off this card.
 */
const getAppealVerdictReviewItems = (
  defendant: Pick<Defendant, 'appealVerdicts'>,
  prosecutionAppealDeadline: Date | undefined,
  appealRulingType: AppealRulingType | null | undefined,
): VerdictTimelineItem[] => {
  const verdictRecord = { appealVerdicts: defendant.appealVerdicts }
  const deadline = getPublicProsecutorCourtOfAppealsVerdictItems(
    {},
    prosecutionAppealDeadline,
    true,
    appealRulingType,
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
 * The card on what the Court of Appeals issued - "Dómur Landsréttar", or
 * "Úrskurður Landsréttar" - of each defendant the prosecutor decides on.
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
  appealRulingType?: AppealRulingType | null,
): AppealVerdictReviewCard[] =>
  defendants
    .map((defendant) => ({
      defendant,
      items: getAppealVerdictReviewItems(
        defendant,
        prosecutionAppealDeadline,
        appealRulingType,
      ),
    }))
    .filter(({ items }) => items.length > 0)

// The line under the decision's heading, in the words of the district court
// round. Without a verdict date there is no deadline, and so no line.
export const getAppealVerdictReviewDeadlineText = (
  deadline: { deadlineDate: Date; isDeadlineExpired: boolean } | undefined,
  appealRulingType?: AppealRulingType | null,
): string | undefined =>
  deadline
    ? `Frestur til að ${
        isCourtOfAppealsRuling(appealRulingType)
          ? 'kæra úrskurð'
          : 'áfrýja dómi'
      } ${deadline.isDeadlineExpired ? 'rann' : 'rennur'} út ${formatDate(
        deadline.deadlineDate,
      )}`
    : undefined

// What the page is about while the court of appeals verdict is decided on,
// named by what the court issued: "Dómur", or "Úrskurður" when it ruled. The
// heading and the tag beside it both say it. A completed appeal always has a
// ruling type; a verdict is what one that somehow has none would be.
export const getAppealVerdictTitle = (
  appealRulingType: AppealRulingType | null | undefined,
): string =>
  appealRulingTypeLabels[appealRulingType ?? AppealRulingType.VERDICT]
