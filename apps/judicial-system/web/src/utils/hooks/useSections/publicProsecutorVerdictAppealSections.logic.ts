import type { RouteSection } from '@judicial/judicial-system-web/src/components/PageLayout/PageLayout'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealCaseState } from '@judicial/judicial-system-web/src/graphql/schema'

export type PublicProsecutorVerdictAppealStage =
  | 'appeal'
  | 'courtOfAppeals'
  | 'outcome'

type VerdictAppeal = Pick<
  AppealCase,
  'appealState' | 'appealCaseNumber' | 'appealSummonses'
>

/**
 * How far a verdict appeal has come, as the public prosecutor's office follows
 * it. The appeal is the office's own until it reaches the court of appeals:
 * a summons sent there, or the court's own case number on it, marks the hand
 * over. A verdict appeal is never "received" the way a ruling appeal is, so
 * neither its state nor appealReceivedByCourtDate can tell. It ends when the
 * court completes it.
 */
export const getPublicProsecutorVerdictAppealStage = (
  verdictAppealCase?: VerdictAppeal | null,
): PublicProsecutorVerdictAppealStage => {
  // A withdrawn appeal is behind the office, not ahead of it: the steps show
  // past one only while a new appeal is being registered, and that is where
  // the office is.
  if (verdictAppealCase?.appealState === AppealCaseState.WITHDRAWN) {
    return 'appeal'
  }

  if (verdictAppealCase?.appealState === AppealCaseState.COMPLETED) {
    return 'outcome'
  }

  if (
    verdictAppealCase?.appealState === AppealCaseState.READY_TO_COMPLETE ||
    verdictAppealCase?.appealCaseNumber ||
    verdictAppealCase?.appealSummonses?.some(
      (summons) => summons.sentToCourtOfAppealsDate,
    )
  ) {
    return 'courtOfAppeals'
  }

  return 'appeal'
}

/**
 * The steps the public prosecutor's office sees after "Máli lokið" on an
 * appealed case. Which one is active follows the appeal, not the page: the
 * steps describe where the case is, the same on every page of it. The last
 * one is shown active once reached, as the last step of a finished case is
 * everywhere else.
 */
export const getPublicProsecutorVerdictAppealSections = (
  verdictAppealCase?: VerdictAppeal | null,
): RouteSection[] => {
  const stage = getPublicProsecutorVerdictAppealStage(verdictAppealCase)

  return [
    { name: 'Áfrýjun', isActive: stage === 'appeal', children: [] },
    {
      name: 'Málsmeðferð Landsréttar',
      isActive: stage === 'courtOfAppeals',
      children: [],
    },
    { name: 'Niðurstaða', isActive: stage === 'outcome', children: [] },
  ]
}
