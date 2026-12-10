import { ForbiddenException } from '@nestjs/common'

import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseTransition,
  AppealCaseType,
  CaseDecision,
  CaseState,
  isRestrictionCase,
} from '@judicial/judicial-system/types'

import { nowFactory } from '../../../factories'
import {
  AppealCase,
  Case,
  UpdateAppealCase,
  UpdateCase,
} from '../../repository'

export interface AppealTransitionResult {
  caseUpdate: UpdateCase
  appealCaseUpdate: UpdateAppealCase
}

type AppealTransition = (
  theCase: Case,
  appealCase: AppealCase,
) => AppealTransitionResult

// A verdict appeal takes its own route. It is received when the court of
// appeals registers its case number for the first time, which the backend
// applies itself as part of that update (APPEALED -> RECEIVED); no user
// requests it. The court confirms how the appeal ended whether or not it has
// been received (APPEALED or RECEIVED -> READY_TO_COMPLETE), goes back when the
// court changes what it confirmed (READY_TO_COMPLETE -> RECEIVED when the
// appeal has a case number, else APPEALED), and the appeal is completed when
// the outcome is released (READY_TO_COMPLETE -> COMPLETED). It is never
// reopened. Each rule therefore names the states it applies from for a verdict
// appeal separately; an empty list refuses the transition for that kind of
// appeal altogether.
interface AppealCaseRule {
  fromAppealStates: AppealCaseState[]
  fromVerdictAppealStates: AppealCaseState[]
  transition: AppealTransition
}

const appealCaseStateMachine: Map<AppealCaseTransition, AppealCaseRule> =
  new Map([
    [
      AppealCaseTransition.RECEIVE_APPEAL,
      {
        fromAppealStates: [AppealCaseState.APPEALED],
        fromVerdictAppealStates: [AppealCaseState.APPEALED],
        transition: (): AppealTransitionResult => ({
          caseUpdate: {},
          appealCaseUpdate: {
            appealState: AppealCaseState.RECEIVED,
            appealReceivedByCourtDate: nowFactory(),
          },
        }),
      },
    ],
    [
      AppealCaseTransition.MARK_APPEAL_READY_TO_COMPLETE,
      {
        fromAppealStates: [],
        fromVerdictAppealStates: [
          AppealCaseState.APPEALED,
          AppealCaseState.RECEIVED,
        ],
        // The date the court entered for the appeal's end is kept.
        transition: (): AppealTransitionResult => ({
          caseUpdate: {},
          appealCaseUpdate: { appealState: AppealCaseState.READY_TO_COMPLETE },
        }),
      },
    ],
    [
      AppealCaseTransition.UNMARK_APPEAL_READY_TO_COMPLETE,
      {
        fromAppealStates: [],
        fromVerdictAppealStates: [AppealCaseState.READY_TO_COMPLETE],
        // The court changed what it confirmed, so it has to confirm the
        // appeal again. Everything it recorded is kept. The appeal goes back
        // to RECEIVED when the court has registered its case number, and to
        // APPEALED when it has not.
        transition: (
          _: Case,
          appealCase: AppealCase,
        ): AppealTransitionResult => ({
          caseUpdate: {},
          appealCaseUpdate: {
            appealState: appealCase.appealCaseNumber
              ? AppealCaseState.RECEIVED
              : AppealCaseState.APPEALED,
          },
        }),
      },
    ],
    [
      AppealCaseTransition.COMPLETE_APPEAL,
      {
        fromAppealStates: [AppealCaseState.RECEIVED, AppealCaseState.WITHDRAWN],
        fromVerdictAppealStates: [AppealCaseState.READY_TO_COMPLETE],
        transition: (
          theCase: Case,
          appealCase: AppealCase,
        ): AppealTransitionResult => {
          const caseUpdate: UpdateCase = {}
          const currentDecision = theCase.decision

          if (
            isRestrictionCase(theCase.type) &&
            theCase.state === CaseState.ACCEPTED &&
            (currentDecision === CaseDecision.ACCEPTING ||
              currentDecision === CaseDecision.ACCEPTING_PARTIALLY)
          ) {
            const currentAppealRulingDecision = appealCase.appealRulingDecision

            if (
              currentAppealRulingDecision ===
                AppealCaseRulingDecision.CHANGED ||
              currentAppealRulingDecision ===
                AppealCaseRulingDecision.CHANGED_SIGNIFICANTLY
            ) {
              caseUpdate.validToDate = appealCase.appealValidToDate
              caseUpdate.isCustodyIsolation =
                appealCase.isAppealCustodyIsolation
              caseUpdate.isolationToDate = appealCase.appealIsolationToDate
            } else if (
              currentAppealRulingDecision === AppealCaseRulingDecision.REPEAL
            ) {
              caseUpdate.validToDate = nowFactory()
            }
          }

          // The court of appeals enters the date a verdict appeal ended
          // itself, so it is kept, and the release is dated on its own; any
          // other appeal is dated by its completion, also when it is completed
          // again after being reopened.
          if (appealCase.appealType === AppealCaseType.VERDICT) {
            return {
              caseUpdate,
              appealCaseUpdate: {
                appealState: AppealCaseState.COMPLETED,
                appealCompletedDate: nowFactory(),
              },
            }
          }

          return {
            caseUpdate,
            appealCaseUpdate: {
              appealState: AppealCaseState.COMPLETED,
              appealRulingDate: nowFactory(),
            },
          }
        },
      },
    ],
    [
      AppealCaseTransition.REOPEN_APPEAL,
      {
        fromAppealStates: [AppealCaseState.COMPLETED],
        fromVerdictAppealStates: [],
        transition: (): AppealTransitionResult => ({
          caseUpdate: {},
          appealCaseUpdate: { appealState: AppealCaseState.RECEIVED },
        }),
      },
    ],
    [
      AppealCaseTransition.WITHDRAW_APPEAL,
      {
        fromAppealStates: [AppealCaseState.APPEALED, AppealCaseState.RECEIVED],
        fromVerdictAppealStates: [
          AppealCaseState.APPEALED,
          AppealCaseState.RECEIVED,
        ],
        transition: (
          _: Case,
          appealCase: AppealCase,
        ): AppealTransitionResult => {
          // A received ruling appeal that is withdrawn is discontinued. A
          // verdict appeal is only withdrawn: how it ended is for the court of
          // appeals to record.
          if (
            appealCase.appealType !== AppealCaseType.VERDICT &&
            !appealCase.appealRulingDecision &&
            appealCase.appealState === AppealCaseState.RECEIVED
          ) {
            return {
              caseUpdate: {},
              appealCaseUpdate: {
                appealState: AppealCaseState.WITHDRAWN,
                appealRulingDecision: AppealCaseRulingDecision.DISCONTINUED,
              },
            }
          }

          return {
            caseUpdate: {},
            appealCaseUpdate: { appealState: AppealCaseState.WITHDRAWN },
          }
        },
      },
    ],
  ])

export const transitionAppealCase = (
  transition: AppealCaseTransition,
  theCase: Case,
  appealCase: AppealCase,
): AppealTransitionResult => {
  const currentAppealState = appealCase.appealState

  const rule = appealCaseStateMachine.get(transition)

  if (!rule) {
    throw new ForbiddenException(
      `The transition ${transition} is not a valid appeal case transition`,
    )
  }

  const isVerdictAppeal = appealCase.appealType === AppealCaseType.VERDICT
  const fromAppealStates = isVerdictAppeal
    ? rule.fromVerdictAppealStates
    : rule.fromAppealStates

  if (!currentAppealState || !fromAppealStates.includes(currentAppealState)) {
    throw new ForbiddenException(
      `The appeal transition ${transition} cannot be applied to ${
        isVerdictAppeal ? 'a verdict appeal' : 'an appeal case'
      } in state ${currentAppealState}`,
    )
  }

  return rule.transition(theCase, appealCase)
}
