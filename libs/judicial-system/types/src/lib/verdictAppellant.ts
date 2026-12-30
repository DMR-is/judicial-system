import { AppealCaseRulingDecision, AppealCaseState } from './appealCase'
import { AppealEventType } from './eventLog'
import { prosecutionRoles } from './user'

// A verdict appeal has two sides. The defence side is a defendant appealing -
// through their defender in the system, or registered by the public
// prosecution office on a letter; the prosecution side is the public
// prosecution reviewer appealing the verdict regarding that defendant. Both are
// per defendant, and they are independent: either or both may stand.
export type VerdictAppellantSide = 'DEFENCE' | 'PROSECUTION'

// The fields of an appeal event that decide who appealed a verdict. Typed
// loosely so the backend model and the web's generated GraphQL type both fit:
// the enums are compared as the strings they are, and the timestamp is a Date
// on the backend and an ISO string on the web.
export interface VerdictAppealEvent {
  defendantId?: string | null
  eventType?: string | null
  userRole?: string | null
  created?: Date | string | null
}

const prosecutionRoleNames: string[] = prosecutionRoles

export const getVerdictAppellantSide = (
  userRole?: string | null,
): VerdictAppellantSide =>
  userRole && prosecutionRoleNames.includes(userRole)
    ? 'PROSECUTION'
    : 'DEFENCE'

const getTime = (created?: Date | string | null): number =>
  created ? new Date(created).getTime() : Number.NEGATIVE_INFINITY

// The APPEALED events of the verdict appellants that currently stand: for each
// (defendant, side) the latest APPEALED / APPEAL_WITHDRAWN event decides, so a
// party that withdrew and appealed again while the deadline ran still counts.
// Where an appeal and a withdrawal carry the same timestamp the withdrawal
// decides, so the outcome does not depend on the order of the events.
// Events without a defendant are not verdict appeal events.
export const getStandingVerdictAppealEvents = <T extends VerdictAppealEvent>(
  eventLogs: T[] | null | undefined,
): T[] => {
  const latestByAppellant = new Map<string, T>()

  for (const eventLog of eventLogs ?? []) {
    if (
      !eventLog.defendantId ||
      (eventLog.eventType !== AppealEventType.APPEALED &&
        eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWN)
    ) {
      continue
    }

    const key = `${eventLog.defendantId}:${getVerdictAppellantSide(
      eventLog.userRole,
    )}`
    const latest = latestByAppellant.get(key)

    if (!latest) {
      latestByAppellant.set(key, eventLog)
      continue
    }

    const time = getTime(eventLog.created)
    const latestTime = getTime(latest.created)

    if (
      time > latestTime ||
      (time === latestTime &&
        eventLog.eventType === AppealEventType.APPEAL_WITHDRAWN)
    ) {
      latestByAppellant.set(key, eventLog)
    }
  }

  return Array.from(latestByAppellant.values()).filter(
    (eventLog) => eventLog.eventType === AppealEventType.APPEALED,
  )
}

// Whether the defendant has a standing verdict appeal on either side.
export const isStandingVerdictAppellant = (
  eventLogs: VerdictAppealEvent[] | null | undefined,
  defendantId: string,
): boolean =>
  getStandingVerdictAppealEvents(eventLogs).some(
    (eventLog) => eventLog.defendantId === defendantId,
  )

// The defence's request, still waiting on the public prosecution office, that
// the defendant's verdict appeal be withdrawn. A request is tied to the appeal
// it was made on: it waits while that appeal stands, and is behind us once the
// appeal is withdrawn, so a fresh appeal filed afterwards starts with no
// request. Only the defendant's own appeal can be asked back - the
// prosecution's is the reviewer's decision to change.
export const getPendingVerdictAppealWithdrawalRequest = <
  T extends VerdictAppealEvent,
>(
  eventLogs: T[] | null | undefined,
  defendantId: string,
): T | undefined => {
  const standingAppeal = getStandingVerdictAppealEvents(eventLogs).find(
    (eventLog) =>
      eventLog.defendantId === defendantId &&
      getVerdictAppellantSide(eventLog.userRole) === 'DEFENCE',
  )

  if (!standingAppeal) {
    return undefined
  }

  const appealedTime = getTime(standingAppeal.created)
  let latestRequest: T | undefined

  for (const eventLog of eventLogs ?? []) {
    if (
      eventLog.defendantId !== defendantId ||
      eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWAL_REQUESTED ||
      getTime(eventLog.created) < appealedTime
    ) {
      continue
    }

    if (
      !latestRequest ||
      getTime(eventLog.created) > getTime(latestRequest.created)
    ) {
      latestRequest = eventLog
    }
  }

  return latestRequest
}

// Whether the court of appeals verdict, rather than the district court
// verdict, is the one that counts for the defendant: the verdict appeal is
// completed and the defendant is party to it. A co-defendant who did not
// appeal, and was not appealed against, keeps the district court verdict.
export const isAppealVerdictInEffect = (
  verdictAppealCase:
    | {
        appealState?: string | null
        appealEventLogs?: VerdictAppealEvent[] | null
      }
    | null
    | undefined,
  defendantId: string,
): boolean =>
  verdictAppealCase?.appealState === AppealCaseState.COMPLETED &&
  isStandingVerdictAppellant(verdictAppealCase.appealEventLogs, defendantId)

// Whether a verdict appeal has gone past the prosecution's review of the
// district court verdict: the court of appeals has received it, or any later
// state. From then on the prosecution can no longer appeal regarding any
// defendant. That is all it closes for everyone: whether a defendant's review
// decision can change at all is isReviewDecisionLocked.
export const isVerdictAppealPastReview = (
  verdictAppealCase: { appealState?: string | null } | null | undefined,
): boolean =>
  Boolean(
    verdictAppealCase &&
      verdictAppealCase.appealState !== AppealCaseState.APPEALED &&
      verdictAppealCase.appealState !== AppealCaseState.WITHDRAWN,
  )

// Whether a defendant's review decision on the district court verdict can no
// longer change, because the verdict appeal concerning them is past review.
// It concerns the defendants with a standing appeal on either side: those who
// appealed, and those the prosecution appealed regarding. A co-defendant it
// does not concern is still the reviewer's to decide on - locked with the
// others they would be left undecided for good - only not to appeal
// regarding, see isVerdictAppealPastReview.
//
// The web disables the decision with it and the backend refuses the change
// with it, so the two cannot drift apart.
export const isReviewDecisionLocked = (
  verdictAppealCase:
    | {
        appealState?: string | null
        appealEventLogs?: VerdictAppealEvent[] | null
      }
    | null
    | undefined,
  defendantId: string,
): boolean =>
  isVerdictAppealPastReview(verdictAppealCase) &&
  isStandingVerdictAppellant(verdictAppealCase?.appealEventLogs, defendantId)

// The public prosecution office's record of an acquittal on the verdict that
// counts for the defendant: the court of appeals verdict's record once that
// verdict is in effect, the district court verdict's otherwise. Where the
// court of appeals verdict is in effect but no record of it exists, the
// defendant is not acquitted.
export const isAcquittedOnVerdictInEffect = ({
  verdictAppealCase,
  defendantId,
  isDistrictVerdictAcquitted,
  isAppealVerdictAcquitted,
}: {
  verdictAppealCase: Parameters<typeof isAppealVerdictInEffect>[0]
  defendantId: string
  isDistrictVerdictAcquitted?: boolean | null
  isAppealVerdictAcquitted?: boolean | null
}): boolean =>
  isAppealVerdictInEffect(verdictAppealCase, defendantId)
    ? Boolean(isAppealVerdictAcquitted)
    : Boolean(isDistrictVerdictAcquitted)

// The verdict a defendant was sent to the prison administration on. Each
// defendant is enforced on the verdict that counts for them, so co-defendants
// on one case can be sent on different verdicts: one who did not appeal on the
// district court verdict, one party to the appeal later on the court of
// appeals verdict. Undefined for a defendant not sent.
//
// The verdict is the one that counted when the defendant was sent, not the one
// that counts now: a defendant sent on the district court verdict before the
// court of appeals ruled stays on the district court verdict, even if they are
// party to the appeal. Where either date is missing the send cannot be placed
// before the ruling, and the verdict that counts now decides.
//
// An appeal the court of appeals dismissed from itself, or that was
// discontinued, ended without that court ruling on the district court
// verdict. That verdict stands, and is the one a party to the appeal is
// enforced on whenever they were sent.
export type EnforcedVerdict = 'DISTRICT_COURT' | 'COURT_OF_APPEALS'

const rulingDecisionsLeavingDistrictVerdict: string[] = [
  AppealCaseRulingDecision.DISMISSED_FROM_COURT_OF_APPEAL,
  AppealCaseRulingDecision.DISCONTINUED,
]

export const getEnforcedVerdict = (
  verdictAppealCase:
    | (NonNullable<Parameters<typeof isAppealVerdictInEffect>[0]> & {
        appealRulingDate?: Date | string | null
        appealRulingDecision?: string | null
      })
    | null
    | undefined,
  defendant: {
    id: string
    isSentToPrisonAdmin?: boolean | null
    sentToPrisonAdminDate?: Date | string | null
  },
): EnforcedVerdict | undefined => {
  if (!defendant.isSentToPrisonAdmin) {
    return undefined
  }

  if (!isAppealVerdictInEffect(verdictAppealCase, defendant.id)) {
    return 'DISTRICT_COURT'
  }

  const appealRulingDecision = verdictAppealCase?.appealRulingDecision

  if (
    appealRulingDecision &&
    rulingDecisionsLeavingDistrictVerdict.includes(appealRulingDecision)
  ) {
    return 'DISTRICT_COURT'
  }

  const { sentToPrisonAdminDate } = defendant
  const appealRulingDate = verdictAppealCase?.appealRulingDate

  if (!sentToPrisonAdminDate || !appealRulingDate) {
    return 'COURT_OF_APPEALS'
  }

  return new Date(sentToPrisonAdminDate).getTime() <
    new Date(appealRulingDate).getTime()
    ? 'DISTRICT_COURT'
    : 'COURT_OF_APPEALS'
}
