import type { InstitutionUser } from '@judicial/judicial-system/types'
import {
  hasAllAppealJudges,
  isAppealVerdictInEffect,
  isCourtOfAppealsUser,
  isDefenceUser,
  isPrisonAdminUser,
  isPrisonSystemUser,
  isVerdictAppealConfirmed,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  AppealCase,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealCaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { getVerdictAppealRulingDecisionLabel } from '@judicial/judicial-system-web/src/routes/CourtOfAppeal/VerdictAppealSummary/VerdictAppealSummary.logic'
import { getAppealVerdictReviewDecisionLabel } from '@judicial/judicial-system-web/src/routes/Prosecutor/Indictments/IndictmentOverview/AppealVerdictReview.logic'
import { resolveTargetAppealCaseByAppealCaseId } from '@judicial/judicial-system-web/src/utils/hooks/useTargetAppealCaseByAppealCaseId'

/**
 * Whether the prison administration is shown the Court of Appeals round: the
 * verdict appeal is completed. A rule of the case, not the defendant - a
 * co-defendant outside the appeal sees the same. Never for prison staff, nor
 * while verdict appeals are hidden.
 */
export const isPrisonAdminOnCourtOfAppealsVerdict = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  user: InstitutionUser | undefined,
  isIndictmentAppealEnabled: boolean,
): boolean =>
  isIndictmentAppealEnabled &&
  isPrisonAdminUser(user) &&
  workingCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED

/**
 * Whether the card shows how a verdict appeal ended. The Court of Appeals sees
 * it once the court has confirmed the appeal (ready to complete or completed);
 * every other user only once the appeal is completed and its outcome released.
 * Prison system users are not shown it: the prison administration reads the
 * outcome from the court's concluding words on its own page.
 */
export const shouldShowVerdictAppealOutcome = (
  appealCase:
    | Pick<AppealCase, 'appealType' | 'appealState' | 'appealRulingDecision'>
    | undefined
    | null,
  user?: InstitutionUser,
): boolean =>
  Boolean(
    appealCase?.appealType === AppealCaseType.VERDICT &&
      !isPrisonSystemUser(user) &&
      (isCourtOfAppealsUser(user)
        ? isVerdictAppealConfirmed(appealCase)
        : appealCase.appealState === AppealCaseState.COMPLETED) &&
      getVerdictAppealRulingDecisionLabel(appealCase),
  )

/**
 * Whether a defence user is shown a verdict appeal that is still before the
 * Court of Appeals. They take part in it, and need the court's case number,
 * judges and assistant for it; how it ended is held back until it is
 * completed. A withdrawn appeal is no longer before the court and is left
 * out. A running verdict appeal is the case's current appeal, so it comes
 * ahead of a case level appeal from an earlier round. Never while verdict
 * appeals are hidden.
 */
const isRunningVerdictAppealForDefenceUser = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  user: InstitutionUser | undefined,
  isIndictmentAppealEnabled: boolean,
): boolean => {
  const appealState = workingCase.verdictAppealCase?.appealState

  return (
    isIndictmentAppealEnabled &&
    isDefenceUser(user) &&
    Boolean(appealState) &&
    appealState !== AppealCaseState.WITHDRAWN &&
    appealState !== AppealCaseState.COMPLETED
  )
}

/**
 * The appeal the card's Court of Appeals section describes. An appeal passed
 * in by the page wins, null meaning there is none. Otherwise the appeal named
 * by `appealCaseId` in the query string, and with none named, the case level
 * appeal, then the verdict appeal once it is completed - so the parties see
 * how a verdict appeal ended on their own overview of the case.
 *
 * Prison system users do not get that last fallback. The prison administration
 * instead gets the completed verdict appeal ahead of the case level appeal,
 * while verdict appeals are not hidden: its page is then about the Court of
 * Appeals' verdict from the heading down, and the section must name the same
 * appeal.
 *
 * Defence users get the verdict appeal while it runs as well, see
 * `isRunningVerdictAppealForDefenceUser`.
 */
export const resolveClosedIndictmentAppealCase = (
  workingCase: WorkingCase,
  appealCase: AppealCase | null | undefined,
  appealCaseId: string | undefined,
  user?: InstitutionUser,
  isIndictmentAppealEnabled = false,
): AppealCase | null | undefined => {
  if (appealCase !== undefined) {
    return appealCase
  }

  if (appealCaseId) {
    return resolveTargetAppealCaseByAppealCaseId(workingCase, appealCaseId)
  }

  if (
    isPrisonAdminOnCourtOfAppealsVerdict(
      workingCase,
      user,
      isIndictmentAppealEnabled,
    )
  ) {
    return workingCase.verdictAppealCase
  }

  if (
    isRunningVerdictAppealForDefenceUser(
      workingCase,
      user,
      isIndictmentAppealEnabled,
    )
  ) {
    return workingCase.verdictAppealCase
  }

  if (workingCase.appealCase) {
    return workingCase.appealCase
  }

  if (isPrisonSystemUser(user)) {
    return undefined
  }

  return workingCase.verdictAppealCase?.appealState ===
    AppealCaseState.COMPLETED
    ? workingCase.verdictAppealCase
    : undefined
}

/**
 * The people of the Court of Appeals section, in the order the card lists
 * them. A verdict appeal names the public prosecution office's prosecutor
 * beside the case number, then the judges and the assistant; other appeals
 * list the assistant before the judges and have no prosecutor.
 */
export const getCourtOfAppealsMemberItems = <T>(
  appealCase:
    | Pick<AppealCase, 'appealType' | 'appealJudges'>
    | null
    | undefined,
  appealProsecutorName: string | null | undefined,
  items: {
    appealCaseNumber: T
    appealProsecutor: T
    appealJudges: T
    appealAssistant: T
  },
): T[] => {
  const judges = hasAllAppealJudges(appealCase) ? [items.appealJudges] : []

  if (appealCase?.appealType === AppealCaseType.VERDICT) {
    return [
      items.appealCaseNumber,
      ...(appealProsecutorName ? [items.appealProsecutor] : []),
      ...judges,
      items.appealAssistant,
    ]
  }

  return [items.appealCaseNumber, items.appealAssistant, ...judges]
}

export interface AppealVerdictReviewDecisionLine {
  defendantId: string
  text: string
}

/**
 * The decision on the Court of Appeals' verdict, one line per defendant it was
 * taken for. A defendant sent to the prison administration before the
 * prosecutor decided has no line, and with no line at all the card leaves the
 * decision out rather than fall back to the district court round.
 */
export const getAppealVerdictReviewDecisionLines = (
  defendants:
    | Pick<Defendant, 'id' | 'name' | 'appealVerdictReviewDecision'>[]
    | null
    | undefined,
): AppealVerdictReviewDecisionLine[] =>
  (defendants ?? []).flatMap((defendant) =>
    defendant.appealVerdictReviewDecision
      ? [
          {
            defendantId: defendant.id,
            text: `${defendant.name} - ${getAppealVerdictReviewDecisionLabel(
              defendant.appealVerdictReviewDecision,
              'short',
            )}`,
          },
        ]
      : [],
  )

/**
 * When the Court of Appeals' verdict was signed off: the latest decision
 * taken. Undefined while no defendant has a decision.
 */
export const getAppealVerdictReviewedDate = (
  defendants:
    | Pick<
        Defendant,
        'appealVerdictReviewDecision' | 'appealVerdictReviewedDate'
      >[]
    | null
    | undefined,
): string | undefined =>
  (defendants ?? [])
    .flatMap((defendant) =>
      defendant.appealVerdictReviewDecision &&
      defendant.appealVerdictReviewedDate
        ? [defendant.appealVerdictReviewedDate]
        : [],
    )
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0]

/**
 * The items of the review block on the Court of Appeals' verdict: who reviewed
 * it, then the decisions and the sign-off date once there are any. Empty with
 * no appeal prosecutor - the block is then left out.
 *
 * Only the defendants that verdict counts for are asked: a decision stored on
 * a co-defendant the appeal did not concern is not a decision on it.
 */
export const getAppealVerdictReviewSectionItems = <T>(
  workingCase: Pick<
    WorkingCase,
    'appealProsecutor' | 'defendants' | 'verdictAppealCase'
  >,
  items: {
    reviewer: T
    decision: (lines: AppealVerdictReviewDecisionLine[]) => T
    reviewedDate: (date: string) => T
  },
): T[] => {
  if (!workingCase.appealProsecutor?.name) {
    return []
  }

  const defendants = (workingCase.defendants ?? []).filter((defendant) =>
    isAppealVerdictInEffect(workingCase.verdictAppealCase, defendant.id),
  )
  const lines = getAppealVerdictReviewDecisionLines(defendants)
  const reviewedDate = getAppealVerdictReviewedDate(defendants)

  return [
    items.reviewer,
    ...(lines.length > 0 ? [items.decision(lines)] : []),
    ...(reviewedDate ? [items.reviewedDate(reviewedDate)] : []),
  ]
}
