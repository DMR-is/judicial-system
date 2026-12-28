import { RolesRule, RulesType } from '@judicial/judicial-system/auth'
import {
  AppealCaseTransition,
  AppealCaseType,
  AppealEventType,
  isProsecutionUser,
  isProsecutionUserAtOffice,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { AppealCase, Case } from '../../repository'
import {
  canWithdrawCaseLevelAppeal,
  isInCourtRulingOrderAppeal,
  userHasActiveInCourtAppeal,
} from '../appealCase.helpers'
import { UpdateAppealCaseDto } from '../dto/updateAppealCase.dto'

const prosecutorFields: (keyof UpdateAppealCaseDto)[] = [
  'requestAppealRulingNotToBePublished',
]

const courtOfAppealsUpdateFields: (keyof UpdateAppealCaseDto)[] = [
  'appealCaseNumber',
  'courtOfAppealsCaseName',
  'appealAssistantId',
  'appealJudgeIds',
  'appealConclusion',
  'appealRulingDecision',
  'appealRulingType',
  'appealRulingDate',
  'appealRulingModifiedHistory',
  'appealValidToDate',
  'isAppealCustodyIsolation',
  'appealIsolationToDate',
  'verdictAppealStatus',
]

// Court of appeals update rules
export const courtOfAppealsJudgeUpdateRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_JUDGE,
  type: RulesType.FIELD,
  dtoFields: courtOfAppealsUpdateFields,
}

export const courtOfAppealsRegistrarUpdateRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_REGISTRAR,
  type: RulesType.FIELD,
  dtoFields: courtOfAppealsUpdateFields,
}

export const courtOfAppealsAssistantUpdateRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_ASSISTANT,
  type: RulesType.FIELD,
  dtoFields: courtOfAppealsUpdateFields,
}

// Court of appeals transition rules
export const courtOfAppealsJudgeTransitionRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_JUDGE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [
    AppealCaseTransition.MARK_APPEAL_READY_TO_COMPLETE,
    AppealCaseTransition.COMPLETE_APPEAL,
    AppealCaseTransition.REOPEN_APPEAL,
  ],
}

export const courtOfAppealsRegistrarTransitionRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_REGISTRAR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [
    AppealCaseTransition.MARK_APPEAL_READY_TO_COMPLETE,
    AppealCaseTransition.COMPLETE_APPEAL,
    AppealCaseTransition.REOPEN_APPEAL,
  ],
}

export const courtOfAppealsAssistantTransitionRule: RolesRule = {
  role: UserRole.COURT_OF_APPEALS_ASSISTANT,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [
    AppealCaseTransition.MARK_APPEAL_READY_TO_COMPLETE,
    AppealCaseTransition.COMPLETE_APPEAL,
    AppealCaseTransition.REOPEN_APPEAL,
  ],
}

// District court transition rules (receive appeal)
export const districtCourtJudgeTransitionRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_JUDGE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.RECEIVE_APPEAL],
}

export const districtCourtRegistrarTransitionRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_REGISTRAR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.RECEIVE_APPEAL],
}

// A ruling appeal belongs to the proceedings in the district court, where the
// prosecution party is the office that prosecutes the case. A prosecutor at the
// public prosecutor's office can write a case of another office - as its
// reviewer, or to argue its verdict appeal - and that must not make them a
// party to its ruling appeals. Verdict appeals are left as they were: they are
// argued by the public prosecutor's office, so the prosecuting office is not
// the test there, and which prosecutor may write the case is CaseWriteGuard's
// to decide.
const isProsecutionPartyOfAppeal = (request: {
  user?: { currentUser?: User }
  case?: Case
  appealCase?: AppealCase
}): boolean => {
  const user = request.user?.currentUser
  const theCase = request.case
  const appealCase = request.appealCase

  if (!user || !theCase || !appealCase) {
    return false
  }

  return (
    appealCase.appealType === AppealCaseType.VERDICT ||
    isProsecutionUserAtOffice(user, theCase.prosecutorsOfficeId)
  )
}

// Prosecutor update rules. Asking that the court of appeals' ruling not be
// published is the prosecution party's request to make.
export const prosecutorUpdateRule: RolesRule = {
  role: UserRole.PROSECUTOR,
  type: RulesType.FIELD,
  dtoFields: prosecutorFields,
  canActivate: (request) => isProsecutionPartyOfAppeal(request),
}

export const prosecutorRepresentativeUpdateRule: RolesRule = {
  role: UserRole.PROSECUTOR_REPRESENTATIVE,
  type: RulesType.FIELD,
  dtoFields: prosecutorFields,
  canActivate: (request) => isProsecutionPartyOfAppeal(request),
}

// Event log rules. Sending a statement is the one event both sides record
// through the event log routes; the defence has a second, the request to
// withdraw a verdict appeal, on its own rule below. The other event types are
// written by the service as a side effect of the action they describe -
// appealing, withdrawing, receiving - and must not be posted on their own: an
// APPEALED event would make the party an appellant of an appeal it never filed.
const partyEventTypes = [AppealEventType.APPEAL_STATEMENT_SENT]

export const prosecutorEventLogRule: RolesRule = {
  role: UserRole.PROSECUTOR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'eventType',
  dtoFieldValues: partyEventTypes,
  canActivate: (request) => isProsecutionPartyOfAppeal(request),
}

export const prosecutorRepresentativeEventLogRule: RolesRule = {
  role: UserRole.PROSECUTOR_REPRESENTATIVE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'eventType',
  dtoFieldValues: partyEventTypes,
  canActivate: (request) => isProsecutionPartyOfAppeal(request),
}

// Which defence user may record a statement on the appeal is decided by
// CaseWriteGuard and the service, from the parties the user represents. The
// defence has one event more: asking the public prosecution office to withdraw
// a defendant's verdict appeal. Like a statement it is the action itself, not
// the trace of another, and the service decides for whom it may be asked.
export const defenderEventLogRule: RolesRule = {
  role: UserRole.DEFENDER,
  type: RulesType.FIELD_VALUES,
  dtoField: 'eventType',
  dtoFieldValues: [
    ...partyEventTypes,
    AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
  ],
}

// Determines whether the user (prosecution or defence) is an appellant of the
// appeal case being transitioned, and so may withdraw it. Handles case-level
// and ruling-order, in-court and out-of-court appeals.
const userAppealedAppealCase = (request: {
  user?: { currentUser?: User }
  case?: Case
  appealCase?: AppealCase
  body?: { defendantId?: string }
}): boolean => {
  const user = request.user?.currentUser
  const theCase = request.case
  const appealCase = request.appealCase

  if (!user || !theCase || !appealCase) {
    return false
  }

  // The prosecution's verdict appeal is the reviewer's review decision, so it
  // is withdrawn by changing that decision, which withdraws the appeal in the
  // same transaction (see handleVerdictAppealUpdates in the defendant service).
  // Withdrawing it here would leave the decision standing at appeal with no
  // appeal behind it. The defence does not withdraw a verdict appeal either:
  // it asks the public prosecution office to, on the event log route, and the
  // office withdraws it. That leaves the office, which has a rule of its own.
  if (appealCase.appealType === AppealCaseType.VERDICT) {
    return false
  }

  // Only the prosecuting office withdraws the prosecution's ruling appeal.
  // Verdict appeals never get here - they were turned away above.
  if (isProsecutionUser(user) && !isProsecutionPartyOfAppeal(request)) {
    return false
  }

  // In-court ruling-order appeals are per party and withdrawn on the decision
  // row, which is the live state; the event log only catches up on
  // confirmation. So authorize from the decision: the user's party appealed in
  // court and has not already withdrawn.
  if (
    appealCase.rulingFileId &&
    isInCourtRulingOrderAppeal(theCase, appealCase.rulingFileId)
  ) {
    return userHasActiveInCourtAppeal(theCase, appealCase.rulingFileId, user)
  }

  // Out-of-court and case-level appeals: the appellant is read from the
  // APPEALED event log, resolved to the current representative (survives a
  // defender swap). On a request case each appellant withdraws only its own
  // appeal, so the user must still have one standing: authorize through
  // canWithdraw... rather than plain userIsAppellant.
  return canWithdrawCaseLevelAppeal(theCase, appealCase, user)
}

// Prosecutor transition rules
export const prosecutorTransitionRule: RolesRule = {
  role: UserRole.PROSECUTOR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.WITHDRAW_APPEAL],
  canActivate: (request) => userAppealedAppealCase(request),
}
export const prosecutorRepresentativeTransitionRule: RolesRule = {
  role: UserRole.PROSECUTOR_REPRESENTATIVE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.WITHDRAW_APPEAL],
  canActivate: (request) => userAppealedAppealCase(request),
}

export const defenderTransitionRule: RolesRule = {
  role: UserRole.DEFENDER,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.WITHDRAW_APPEAL],
  canActivate: (request) => userAppealedAppealCase(request),
}

// Public prosecution office rules. The office registers verdict appeals that
// reach it outside the system - by letter or email - and may withdraw them
// again. It has no part in ruling appeals, so both rules are limited to verdict
// appeals: on creation by the requested appeal type, on withdrawal by the type
// of the appeal case being withdrawn.
export const publicProsecutorStaffCreateRule: RolesRule = {
  role: UserRole.PUBLIC_PROSECUTOR_STAFF,
  type: RulesType.FIELD_VALUES,
  dtoField: 'appealType',
  dtoFieldValues: [AppealCaseType.VERDICT],
}

export const publicProsecutorStaffTransitionRule: RolesRule = {
  role: UserRole.PUBLIC_PROSECUTOR_STAFF,
  type: RulesType.FIELD_VALUES,
  dtoField: 'transition',
  dtoFieldValues: [AppealCaseTransition.WITHDRAW_APPEAL],
  canActivate: (request: { appealCase?: AppealCase }) =>
    request.appealCase?.appealType === AppealCaseType.VERDICT,
}
