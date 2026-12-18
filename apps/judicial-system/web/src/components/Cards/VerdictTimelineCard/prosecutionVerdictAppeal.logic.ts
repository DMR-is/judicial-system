import { formatDate } from '@judicial/judicial-system/formatters'
import {
  isStandingVerdictAppellant,
  prosecutionRoles,
} from '@judicial/judicial-system/types'
import type {
  AppealCase,
  AppealEventLog,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealEventType,
} from '@judicial/judicial-system-web/src/graphql/schema'

import type { VerdictTimelineItem } from './VerdictTimelineBody'

// The web's UserRole is the generated GraphQL enum, not the one the shared list
// is typed with, so the two are compared as the strings they both are - the
// same way isProsecutionUser does it.
const prosecutionRoleNames: string[] = prosecutionRoles

const isProsecutionEvent = (eventLog: AppealEventLog): boolean =>
  Boolean(eventLog.userRole && prosecutionRoleNames.includes(eventLog.userRole))

/**
 * The date the prosecution appealed the verdict regarding one defendant, or
 * undefined when it has not - or withdrew again.
 *
 * A verdict appeal has two independent sides per defendant: the defence side is
 * the defendant appealing, the prosecution side is the public prosecution
 * reviewer appealing the verdict regarding them. Only the prosecution side is
 * read here, and for each side the latest APPEALED / APPEAL_WITHDRAWN event
 * decides, so a withdrawal followed by a fresh appeal counts as standing. This
 * mirrors standingVerdictAppellants in the backend.
 *
 * The event's own timestamp is the appeal date: for the prosecution the review
 * decision is the appeal, so the moment it was registered is when it was filed.
 * A defence appeal, which may be registered long after the letter arrived, has
 * its filing date typed in separately on the verdict.
 */
export const getProsecutionVerdictAppealDate = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): string | undefined => {
  let latest: AppealEventLog | undefined

  for (const eventLog of verdictAppealCase?.appealEventLogs ?? []) {
    if (
      eventLog.defendantId !== defendantId ||
      !eventLog.created ||
      !isProsecutionEvent(eventLog) ||
      (eventLog.eventType !== AppealEventType.APPEALED &&
        eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWN)
    ) {
      continue
    }

    if (!latest || eventLog.created > (latest.created ?? '')) {
      latest = eventLog
    }
  }

  return latest?.eventType === AppealEventType.APPEALED
    ? latest.created ?? undefined
    : undefined
}

/**
 * The bullet every card shows once the prosecution has appealed a defendant's
 * verdict - the reviewer's own overview, the public prosecution office's and
 * the defence's - so the three tell the same story in the same words.
 */
export const getProsecutionVerdictAppealItem = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): VerdictTimelineItem | undefined => {
  const appealDate = getProsecutionVerdictAppealDate(
    verdictAppealCase,
    defendantId,
  )

  return appealDate
    ? { text: `Ákæruvaldið áfrýjaði ${formatDate(appealDate)}` }
    : undefined
}

/**
 * Whether this defendant still has a standing verdict appeal on either side.
 * Used to scope case-level prosecution statement-deadline bullets to cards of
 * defendants who are actually part of the appeal.
 *
 * Mirrors standingVerdictAppellants: each side is judged on its own latest
 * APPEALED / APPEAL_WITHDRAWN event, so a defence withdrawal does not erase a
 * standing prosecution appeal (and vice versa).
 */
export const defendantHasStandingVerdictAppeal = (
  verdictAppealCase: Pick<AppealCase, 'appealEventLogs'> | null | undefined,
  defendantId: string,
): boolean => {
  let latestProsecution: AppealEventLog | undefined
  let latestDefence: AppealEventLog | undefined

  for (const eventLog of verdictAppealCase?.appealEventLogs ?? []) {
    if (
      eventLog.defendantId !== defendantId ||
      !eventLog.created ||
      (eventLog.eventType !== AppealEventType.APPEALED &&
        eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWN)
    ) {
      continue
    }

    if (isProsecutionEvent(eventLog)) {
      if (
        !latestProsecution ||
        eventLog.created > (latestProsecution.created ?? '')
      ) {
        latestProsecution = eventLog
      }
    } else if (
      !latestDefence ||
      eventLog.created > (latestDefence.created ?? '')
    ) {
      latestDefence = eventLog
    }
  }

  return (
    latestProsecution?.eventType === AppealEventType.APPEALED ||
    latestDefence?.eventType === AppealEventType.APPEALED
  )
}

/**
 * Whether the review decision is no longer the reviewer's to change, because
 * the appeal it made has moved on.
 *
 * Mirrors the backend rule in defendant.service: a review decision may only
 * change while the verdict appeal case is APPEALED or WITHDRAWN. Every later
 * state - received by the court of appeals, and completed after it - refuses
 * the change, so the page must not offer it.
 */
export const isVerdictAppealPastReview = (
  verdictAppealCase: Pick<AppealCase, 'appealState'> | null | undefined,
): boolean =>
  Boolean(
    verdictAppealCase &&
      verdictAppealCase.appealState !== AppealCaseState.APPEALED &&
      verdictAppealCase.appealState !== AppealCaseState.WITHDRAWN,
  )

/**
 * Whether one defendant's review decision is locked by that.
 *
 * The appeal moving on settles the decision for the defendants it concerns -
 * those who appealed, and those the prosecution appealed regarding. A
 * co-defendant it does not concern is still the reviewer's to decide on;
 * locked with the others they would be left undecided for good. What is
 * closed for them is only the choice to appeal - see
 * isVerdictAppealPastReview, which the page asks for that.
 *
 * Mirrors the backend rule in defendant.service.
 */
export const isReviewDecisionLocked = (
  verdictAppealCase:
    | Pick<AppealCase, 'appealState' | 'appealEventLogs'>
    | null
    | undefined,
  defendantId: string,
): boolean =>
  isVerdictAppealPastReview(verdictAppealCase) &&
  isStandingVerdictAppellant(verdictAppealCase?.appealEventLogs, defendantId)
