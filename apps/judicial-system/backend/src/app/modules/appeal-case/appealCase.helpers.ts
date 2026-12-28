import { v4 as uuid } from 'uuid'

import {
  AppealCaseState,
  AppealCaseType,
  AppealDecisionPartyRole,
  AppealEventType,
  AppealOrigin,
  type AppealStatementParty,
  CaseAppealDecision,
  CaseFileCategory,
  CaseFileState,
  CaseIndictmentRulingDecision,
  DefenderChoice,
  findFiledAppealStatementEvent,
  getAppealDeadlineDate,
  getAppealJudgeUserIds,
  getRequestCaseDefendantAppealDecision,
  getRequestCaseDefenderDefendants,
  getRequestCaseInCourtAppellantDefendantIds,
  getStandingVerdictAppealEvents,
  getVerdictAppellantSide,
  hasFiledAppealStatement,
  isCourtOfAppealsUser,
  isDefenceUser,
  isIndictmentCase,
  isProsecutionUser,
  isRequestCase,
  isSameAppealBench,
  isSameAppealStatementParty,
  prosecutionRoles,
  prosecutionVerdictAppealCaseFileCategories,
  type User,
  UserRole,
  verdictAppealDeclarationFileCategories,
  verdictAppealFileCategories,
  verdictAppealStatementFileCategories,
  VerdictAppealStatus,
  type VerdictAppellantSide,
} from '@judicial/judicial-system/types'

import type { VerdictAppealStatementDeadline } from '../court'
import {
  AppealCase,
  AppealCourtSession,
  AppealDecision,
  AppealEventLog,
  AppealStatementDeadline,
  Case,
  CaseFile,
  CivilClaimant,
  Defendant,
} from '../repository'

// How the court of appeals concludes a verdict appeal is its own until it is
// released. The court confirms the outcome (READY_TO_COMPLETE) and the appeal
// is completed when the outcome is released (COMPLETED). Until then every
// other user is presented with an appeal still in progress, whatever the court
// has saved on it and whether or not it has confirmed it: the outcome is
// withheld, and a confirmed appeal reads as RECEIVED, the state it was
// confirmed from, and as under advisement whatever status the court records.
// Before confirmation a recorded status of completed reads as under advisement.
// Statement deadlines are kept: an appeal under advisement still carries the
// deadlines that ran out, and dropping them at confirmation would tell
// everyone the court has concluded. Once completed, nothing is withheld or
// rewritten. The court's ruling document follows the same line: only the court
// sees it until the appeal is completed (canUserViewCaseFileCategory).
export const getVerdictAppealOutcomeOverride = (
  verdictAppealCase: AppealCase,
  user: User | undefined,
) =>
  isCourtOfAppealsUser(user) ||
  verdictAppealCase.appealState === AppealCaseState.COMPLETED
    ? {}
    : {
        appealRulingDecision: undefined,
        appealRulingType: undefined,
        appealConclusion: undefined,
        appealRulingModifiedHistory: undefined,
        appealRulingDate: undefined,
        ...(verdictAppealCase.appealState === AppealCaseState.READY_TO_COMPLETE
          ? { appealState: AppealCaseState.RECEIVED }
          : {}),
        // A confirmed appeal is under advisement for everyone else, whatever
        // the court records on it afterwards. Before that, a recorded status of
        // completed says the same thing as a confirmed appeal, so it is held
        // where the lists hold it: under advisement.
        ...(verdictAppealCase.appealState ===
          AppealCaseState.READY_TO_COMPLETE ||
        verdictAppealCase.verdictAppealStatus === VerdictAppealStatus.COMPLETED
          ? { verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT }
          : {}),
      }

// What is frozen once a verdict appeal is completed: what the court of appeals
// recorded about how it ended, and the court's case number, name for the
// case, bench and assistant under which it was decided. The name is on the
// letters of appointment, which are written anew each time they are fetched.
const lockedCompletedVerdictAppealFields = [
  'appealRulingDecision',
  'appealRulingType',
  'appealConclusion',
  'appealRulingDate',
  'appealRulingModifiedHistory',
  'verdictAppealStatus',
  'appealCaseNumber',
  'courtOfAppealsCaseName',
  'appealAssistantId',
  'appealJudgeIds',
] as const

type LockedCompletedVerdictAppealField =
  typeof lockedCompletedVerdictAppealFields[number]

const toComparableLockedValue = (value: unknown): unknown =>
  value instanceof Date ? value.getTime() : value ?? undefined

// The locked fields an update to a completed verdict appeal would change. A
// field the update leaves out changes nothing, nor does one sent with the
// value already stored - a form that saves every field it shows sends those
// back. Anything else is a change, an empty or null value included, since it
// is written over what is stored:
// - a note in the modification history is always a change: it is appended to
//   what is there, and an empty or null history is written over it;
// - the bench is a change when it differs from the stored one, in the same
//   judges in the same order, as update replaces it; a null bench is not sent
//   at all, and an empty one clears the bench.
export const changedLockedCompletedVerdictAppealFields = (
  appealCase: Pick<
    AppealCase,
    | Exclude<LockedCompletedVerdictAppealField, 'appealJudgeIds'>
    | 'appealJudges'
  >,
  update: Partial<Record<LockedCompletedVerdictAppealField, unknown>>,
): LockedCompletedVerdictAppealField[] =>
  lockedCompletedVerdictAppealFields.filter((field) => {
    if (field === 'appealJudgeIds') {
      const appealJudgeIds = update.appealJudgeIds

      return (
        Array.isArray(appealJudgeIds) &&
        !isSameAppealBench(appealJudgeIds, getAppealJudgeUserIds(appealCase))
      )
    }

    const value = update[field]

    if (value === undefined) {
      return false
    }

    if (field === 'appealRulingModifiedHistory' && value) {
      return true
    }

    // Dates arrive as dates or as the ISO strings they were sent as.
    const next =
      field === 'appealRulingDate' && typeof value === 'string'
        ? new Date(value)
        : value

    return (
      toComparableLockedValue(next) !==
      toComparableLockedValue(appealCase[field])
    )
  })

// The appeal case a case file belongs to: the ruling-order appeal the file
// carries in its rulingFileId, the verdict appeal for an appeal declaration or
// statement and what is filed with either, and for the files the public
// prosecution office sends in it, or the case-level ruling appeal for
// everything else.
//
// The verdict appeal files need their own arm because they are case level too -
// the verdict appeal and the ruling appeal are told apart by appeal type, not
// by a ruling file.
export const findAppealCaseOfCaseFile = (
  theCase: Case,
  file: Pick<CaseFile, 'rulingFileId' | 'category'>,
): AppealCase | undefined => {
  if (file.rulingFileId) {
    return theCase.rulingOrderAppealCases?.find(
      (appealCase) => appealCase.rulingFileId === file.rulingFileId,
    )
  }

  if (file.category && verdictAppealFileCategories.includes(file.category)) {
    return theCase.verdictAppealCase
  }

  return theCase.appealCase
}

// Defendants and civil claimants a defence user represents. On an indictment
// that is district and/or appeal confirmation; on a request case, which has no
// confirmation, the defendants whose registered defender the user is. Empty
// when the national id matches no party.
export const resolveDefenceParties = (
  theCase: Case,
  nationalId: string,
): { defendantId?: string; civilClaimantId?: string }[] => {
  if (isRequestCase(theCase.type)) {
    return getRequestCaseDefenderDefendants(nationalId, theCase.defendants).map(
      (defendant) => ({ defendantId: defendant.id }),
    )
  }

  if (!isIndictmentCase(theCase.type)) {
    return []
  }

  const parties: { defendantId?: string; civilClaimantId?: string }[] = []

  for (const defendant of theCase.defendants ?? []) {
    if (
      Defendant.isConfirmedDefenderOfDefendant(nationalId, [defendant]) ||
      Defendant.isConfirmedAppealDefenderOfDefendant(nationalId, [defendant])
    ) {
      parties.push({ defendantId: defendant.id })
    }
  }

  for (const civilClaimant of theCase.civilClaimants ?? []) {
    if (
      CivilClaimant.isConfirmedSpokespersonOfCivilClaimant(nationalId, [
        civilClaimant,
      ]) ||
      CivilClaimant.isConfirmedAppealSpokespersonOfCivilClaimant(nationalId, [
        civilClaimant,
      ])
    ) {
      parties.push({ civilClaimantId: civilClaimant.id })
    }
  }

  return parties
}

// The two sides of a verdict appeal and how the standing appellants are read
// from the appeal event log live in the shared types lib, so the web applies
// the same rule. These wrap them for the backend models.
export type { VerdictAppellantSide }

export interface VerdictAppellant {
  defendantId: string
  side: VerdictAppellantSide
}

export const verdictAppellantSide = (
  userRole: UserRole,
): VerdictAppellantSide => getVerdictAppellantSide(userRole)

// The appellants of a verdict appeal that currently stand, read from the appeal
// event log: for each (defendant, side) the latest APPEALED / APPEAL_WITHDRAWN
// event decides, so a party that withdrew and appealed again while the deadline
// ran still counts. Events without a defendant are not verdict appeal events.
export const standingVerdictAppellants = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): VerdictAppellant[] =>
  standingVerdictAppealEvents(appealCase).map((eventLog) => ({
    defendantId: eventLog.defendantId as string,
    side: verdictAppellantSide(eventLog.userRole),
  }))

// The APPEALED event behind each standing appellant, for the callers that need
// more than who appealed - the event's timestamp is when the prosecution filed.
export const standingVerdictAppealEvents = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): AppealEventLog[] =>
  getStandingVerdictAppealEvents(appealCase.appealEventLogs)

// How far a verdict appeal has come, as the public prosecution follows it. The
// stages are read off what each step leaves behind rather than stored, and the
// furthest one reached wins:
//   - NEW: the verdict is appealed and nothing has gone to the court of
//     appeals yet;
//   - SENT: an appeal summons has gone to the court of appeals;
//   - RECEIVED: the court of appeals has given the appeal a case number;
//   - STATEMENT_DEADLINES: a party has a statement deadline still running;
//   - SCHEDULED: the court of appeals has called a session that is yet to be
//     held.
// An appeal that was withdrawn has no stage, since none of these describes it.
//
// Those five are what a list shows until the court of appeals records a status
// of its own. Once it has,
// the recorded status decides the stage instead, and adds the three only the
// court can say:
//   - POSTPONED: the court has postponed the appeal;
//   - UNDER_ADVISEMENT: the appeal has been heard and awaits judgment.
//
// COMPLETED is shown once the appeal is completed, when its outcome is
// released to everyone. Before that nothing about how an appeal ended may
// change for anyone outside the court of appeals, so neither a recorded status
// of completed nor the court's confirmation (READY_TO_COMPLETE) moves a list:
// it keeps the appeal under advisement, which is where an appeal stands before
// it is finished.
export type VerdictAppealProgress =
  | 'NEW'
  | 'SENT'
  | 'RECEIVED'
  | 'STATEMENT_DEADLINES'
  | 'SCHEDULED'
  | 'POSTPONED'
  | 'UNDER_ADVISEMENT'
  | 'COMPLETED'

const recordedVerdictAppealProgress: Record<
  VerdictAppealStatus,
  VerdictAppealProgress
> = {
  [VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED]: 'STATEMENT_DEADLINES',
  [VerdictAppealStatus.COURT_SESSION_SCHEDULED]: 'SCHEDULED',
  [VerdictAppealStatus.POSTPONED]: 'POSTPONED',
  [VerdictAppealStatus.UNDER_ADVISEMENT]: 'UNDER_ADVISEMENT',
  [VerdictAppealStatus.COMPLETED]: 'UNDER_ADVISEMENT',
}

// An appeal that is completed, or that was withdrawn: nothing about its
// progress or its calendar is current any more. An appeal the court has
// confirmed but not completed is not over: outside the court it still reads as
// an appeal under advisement.
export const isVerdictAppealOver = (
  appealCase: Pick<AppealCase, 'appealState'>,
): boolean =>
  appealCase.appealState === AppealCaseState.COMPLETED ||
  appealCase.appealState === AppealCaseState.WITHDRAWN

// What the court of appeals confirms when it confirms how a verdict appeal
// ended, apart from the ruling document itself.
type ConfirmedVerdictAppealOutcome = Pick<
  AppealCase,
  | 'verdictAppealStatus'
  | 'appealRulingDecision'
  | 'appealRulingType'
  | 'appealConclusion'
  | 'appealRulingDate'
>

type ConfirmedVerdictAppealOutcomeUpdate = {
  [Key in keyof ConfirmedVerdictAppealOutcome]?:
    | ConfirmedVerdictAppealOutcome[Key]
    | null
}

const toComparable = (
  value: string | Date | null | undefined,
): string | number | null => {
  if (value === null || value === undefined) {
    return null
  }

  return value instanceof Date ? value.getTime() : value
}

// Whether an update changes any part of a verdict appeal's outcome that the
// court of appeals confirms. A field left out is no change, and neither is one
// sent again with the value already stored: the court's pages resend fields
// they did not touch. Dates are compared by the moment they name.
export const changesConfirmedVerdictAppealOutcome = (
  appealCase: ConfirmedVerdictAppealOutcome,
  update: ConfirmedVerdictAppealOutcomeUpdate,
): boolean => {
  const fields: (keyof ConfirmedVerdictAppealOutcome)[] = [
    'verdictAppealStatus',
    'appealRulingDecision',
    'appealRulingType',
    'appealConclusion',
    'appealRulingDate',
  ]

  return fields.some((field) => {
    const next = update[field]

    if (next === undefined) {
      return false
    }

    return toComparable(next) !== toComparable(appealCase[field])
  })
}

// The session the court of appeals holds next: the earliest one still ahead.
export const nextAppealCourtSession = (
  appealCase: Pick<AppealCase, 'courtSessions'>,
  now: Date,
): AppealCourtSession | undefined =>
  (appealCase.courtSessions ?? [])
    .filter((session) => session.sessionDate >= now)
    .sort((a, b) => a.sessionDate.getTime() - b.sessionDate.getTime())[0]

// The session a list shows for a verdict appeal, or 'POSTPONED' when the court
// of appeals has postponed it and there is none to show.
//
// The status the court has recorded decides, the way the district court's
// decision decides its court date: while the court is calling sessions, that
// is the next one, or the last one held when none is ahead - the status says
// the appeal is still on the calendar, which explains a date that has passed.
// Any other recorded status means no session is current. Until the court has
// recorded one, only a session still ahead is shown. An appeal the court has
// confirmed is under advisement for everyone outside the court, whatever
// status the court records on it afterwards, so it has no current session.
export const currentAppealCourtSession = (
  appealCase: Pick<
    AppealCase,
    'appealState' | 'verdictAppealStatus' | 'courtSessions'
  >,
  now: Date,
): AppealCourtSession | 'POSTPONED' | undefined => {
  if (
    isVerdictAppealOver(appealCase) ||
    appealCase.appealState === AppealCaseState.READY_TO_COMPLETE
  ) {
    return undefined
  }

  const next = nextAppealCourtSession(appealCase, now)

  switch (appealCase.verdictAppealStatus) {
    case undefined:
    case null:
      return next
    case VerdictAppealStatus.COURT_SESSION_SCHEDULED:
      return (
        next ??
        [...(appealCase.courtSessions ?? [])].sort(
          (a, b) => b.sessionDate.getTime() - a.sessionDate.getTime(),
        )[0]
      )
    case VerdictAppealStatus.POSTPONED:
      return 'POSTPONED'
    default:
      return undefined
  }
}

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000

// A statement deadline is a day, stored as the midnight that day starts on,
// and the party has the whole of it: the deadline runs until the day is over.
export const isStatementDeadlineExpired = (
  deadline: Date,
  now: Date = new Date(Date.now()),
): boolean => now.getTime() >= deadline.getTime() + DAY_IN_MILLISECONDS

const isStatementDeadlineRunning = (deadline: Date, now: Date): boolean =>
  !isStatementDeadlineExpired(deadline, now)

export const verdictAppealProgress = (
  appealCase: Pick<
    AppealCase,
    | 'appealState'
    | 'verdictAppealStatus'
    | 'appealCaseNumber'
    | 'sentAppealSummonses'
    | 'courtSessions'
    | 'statementDeadlines'
  >,
  now: Date,
): VerdictAppealProgress | undefined => {
  if (appealCase.appealState === AppealCaseState.WITHDRAWN) {
    return undefined
  }

  // A completed appeal has its outcome released, so it is shown as completed.
  if (appealCase.appealState === AppealCaseState.COMPLETED) {
    return 'COMPLETED'
  }

  // An appeal the court has confirmed is not shown as concluded. This is read
  // by lists outside the court of appeals, and until the outcome is released
  // nothing about the appeal may change for anyone else, so it stays under
  // advisement - where a recorded status of completed leaves it too.
  if (appealCase.appealState === AppealCaseState.READY_TO_COMPLETE) {
    return 'UNDER_ADVISEMENT'
  }

  if (appealCase.verdictAppealStatus) {
    return recordedVerdictAppealProgress[appealCase.verdictAppealStatus]
  }

  if (nextAppealCourtSession(appealCase, now)) {
    return 'SCHEDULED'
  }

  if (
    (appealCase.statementDeadlines ?? []).some((statementDeadline) =>
      isStatementDeadlineRunning(statementDeadline.deadline, now),
    )
  ) {
    return 'STATEMENT_DEADLINES'
  }

  if (appealCase.appealCaseNumber) {
    return 'RECEIVED'
  }

  if ((appealCase.sentAppealSummonses ?? []).length > 0) {
    return 'SENT'
  }

  return 'NEW'
}

export const hasStandingVerdictAppeal = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  defendantId: string,
  side: VerdictAppellantSide,
): boolean =>
  standingVerdictAppellants(appealCase).some(
    (appellant) =>
      appellant.defendantId === defendantId && appellant.side === side,
  )

// The defendants a verdict appeal concerns: those with a standing appeal on
// either side, their own or the prosecution's against them. Each once.
export const verdictAppealConcernedDefendantIds = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): string[] => [
  ...new Set(
    standingVerdictAppellants(appealCase).map(
      (appellant) => appellant.defendantId,
    ),
  ),
]

// The defendants whose own (defence-side) verdict appeal stands.
export const standingVerdictAppellantIds = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): string[] =>
  standingVerdictAppellants(appealCase)
    .filter((appellant) => appellant.side === 'DEFENCE')
    .map((appellant) => appellant.defendantId)

// Resolves the appeal decision (Ákvörðun um kæru) recorded in court for the
// party the user acts for - the prosecution, or the specific defendant / civil
// claimant the defence user is the confirmed representative of. Used to decide
// what a user may do with an in-court ruling-order appeal (withdraw it, or -
// for the ACCEPT rule - whether it waived its appeal right).
export const findUserRulingOrderAppealDecision = (
  theCase: Case,
  rulingFileId: string,
  user: User,
): AppealDecision | undefined => {
  let partyRole: AppealDecisionPartyRole
  let defendantId: string | undefined
  let civilClaimantId: string | undefined

  if (isProsecutionUser(user)) {
    partyRole = AppealDecisionPartyRole.PROSECUTOR
  } else if (isDefenceUser(user)) {
    const defendant = theCase.defendants?.find(
      (d) =>
        d.isDefenderChoiceConfirmed &&
        d.defenderNationalId &&
        d.defenderNationalId === user.nationalId,
    )
    const civilClaimant = theCase.civilClaimants?.find(
      (c) =>
        c.isSpokespersonConfirmed &&
        c.spokespersonNationalId &&
        c.spokespersonNationalId === user.nationalId,
    )

    if (defendant) {
      partyRole = AppealDecisionPartyRole.DEFENDANT
      defendantId = defendant.id
    } else if (civilClaimant) {
      partyRole = AppealDecisionPartyRole.CIVIL_CLAIMANT
      civilClaimantId = civilClaimant.id
    } else {
      return undefined
    }
  } else {
    return undefined
  }

  return theCase.appealDecisions?.find(
    (appealDecision) =>
      appealDecision.rulingFileId === rulingFileId &&
      appealDecision.partyRole === partyRole &&
      (appealDecision.defendantId ?? null) === (defendantId ?? null) &&
      (appealDecision.civilClaimantId ?? null) === (civilClaimantId ?? null),
  )
}

// Every in-court appeal decision for this ruling that belongs to a party the
// user currently, and confirmedly, acts for: the prosecution's decision, or -
// for a defence user - the decision of every defendant / civil claimant they
// are the confirmed representative of. Unlike findUserRulingOrderAppealDecision
// (which resolves a single party) this covers a lawyer with several clients, so
// withdrawal can act on all of them at once, mirroring how an appeal is made
// for all represented parties.
export const userRulingOrderAppealDecisions = (
  theCase: Case,
  rulingFileId: string,
  user: User,
): AppealDecision[] => {
  const decisions = (theCase.appealDecisions ?? []).filter(
    (decision) => decision.rulingFileId === rulingFileId,
  )

  if (isProsecutionUser(user)) {
    return decisions.filter(
      (decision) => decision.partyRole === AppealDecisionPartyRole.PROSECUTOR,
    )
  }

  if (!isDefenceUser(user)) {
    return []
  }

  return decisions.filter((decision) => {
    if (
      decision.partyRole === AppealDecisionPartyRole.DEFENDANT &&
      decision.defendantId
    ) {
      return Defendant.isConfirmedDefenderOfDefendant(
        user.nationalId,
        theCase.defendants?.filter((d) => d.id === decision.defendantId),
      )
    }

    if (
      decision.partyRole === AppealDecisionPartyRole.CIVIL_CLAIMANT &&
      decision.civilClaimantId
    ) {
      return CivilClaimant.isConfirmedSpokespersonOfCivilClaimant(
        user.nationalId,
        theCase.civilClaimants?.filter(
          (c) => c.id === decision.civilClaimantId,
        ),
      )
    }

    return false
  })
}

// True when the ruling order was appealed in court - i.e. some party recorded a
// decision = APPEAL for it. Distinguishes in-court appeals (withdrawn per
// party) from out-of-court ones (a single appellant on the appeal case).
export const isInCourtRulingOrderAppeal = (
  theCase: Case,
  rulingFileId: string,
): boolean =>
  Boolean(
    theCase.appealDecisions?.some(
      (appealDecision) =>
        appealDecision.rulingFileId === rulingFileId &&
        appealDecision.decision === CaseAppealDecision.APPEAL,
    ),
  )

// True when any party the user acts for appealed this ruling order in court and
// has not yet withdrawn - i.e. the user may withdraw it. Resolves across every
// represented party, so a lawyer with several clients may withdraw as long as
// at least one of them still has a standing in-court appeal.
export const userHasActiveInCourtAppeal = (
  theCase: Case,
  rulingFileId: string,
  user: User,
): boolean =>
  userRulingOrderAppealDecisions(theCase, rulingFileId, user).some(
    (decision) =>
      decision.decision === CaseAppealDecision.APPEAL &&
      !decision.withdrawnDate,
  )

// The party that appealed a ruling in court, as recorded on the APPEALED event:
// the appellant's side (userRole) plus, for the defence, the specific party.
// The side is durable for display; the party (defendantId / civilClaimantId) is
// the durable authorization key that later dereferences to the party's
// *current* defender / spokesperson.
export interface InCourtAppellant {
  appellantRole: UserRole
  defendantId?: string
  civilClaimantId?: string
}

// Maps standing in-court APPEAL decisions to their appellants. Withdrawn
// decisions are skipped - a withdrawn party is no longer an appellant.
export const inCourtAppellantsFromDecisions = (
  decisions: AppealDecision[],
): InCourtAppellant[] =>
  decisions
    .filter((d) => d.decision === CaseAppealDecision.APPEAL && !d.withdrawnDate)
    .map((d) => {
      switch (d.partyRole) {
        case AppealDecisionPartyRole.PROSECUTOR:
          return { appellantRole: UserRole.PROSECUTOR }
        case AppealDecisionPartyRole.DEFENDANT:
          return {
            appellantRole: UserRole.DEFENDER,
            defendantId: d.defendantId,
          }
        case AppealDecisionPartyRole.CIVIL_CLAIMANT:
          return {
            appellantRole: UserRole.DEFENDER,
            civilClaimantId: d.civilClaimantId,
          }
      }
    })

// Builds an APPEALED event-log row for an appeal made in court. Unlike an
// out-of-court appeal - where the actor *is* the appellant - an in-court appeal
// is performed by the party but recorded by the court, so the two are split:
//   - userRole + defendantId / civilClaimantId identify who appealed (the
//     appellant's side and, for the defence, the party);
//   - the actor snapshot (userId / nationalId / name ...) identifies the court
//     user who confirmed the session, for display / audit only.
export const buildInCourtAppealedEvent = (params: {
  theCase: Case
  appealCase: AppealCase
  appellant: InCourtAppellant
  actor: User
}): Partial<AppealEventLog> => {
  const { theCase, appealCase, appellant, actor } = params

  return {
    caseId: theCase.id,
    appealCaseId: appealCase.id,
    eventType: AppealEventType.APPEALED,
    // Recorded, not derived: correction reconciliation may discard an in-court
    // appeal whose decision was corrected away, but must never discard an
    // out-of-court one, and the decision rows alone cannot tell them apart.
    appealOrigin: AppealOrigin.IN_COURT,
    userRole: appellant.appellantRole,
    defendantId: appellant.defendantId,
    civilClaimantId: appellant.civilClaimantId,
    userId: actor.id,
    nationalId: actor.nationalId,
    userName: actor.name,
    userTitle: actor.title,
    institutionName: actor.institution?.name,
  }
}

export interface ConfirmedAppealAdvocate {
  name?: string | null
  nationalId?: string | null
  email?: string | null
}

/**
 * The record of the court of appeals settling who represents one party in the
 * appeal.
 *
 * It exists for the letter of appointment, which is signed by whoever
 * confirmed the advocate and dated the day they did it - neither of which the
 * party row keeps. The letter reads only the latest such event per party.
 *
 * It also names the advocate confirmed, which the party row forgets once the
 * court picks another. The event before the latest is how the advocate who
 * was replaced is found and told. Left out when the confirmation records
 * that the party has no advocate.
 *
 * userRole is the actor's own role here. The column usually carries the
 * appellant's side, but a confirmation has no appellant: it is an act of the
 * court, and the court is who it names.
 */
export const buildAdvocateConfirmedEvent = (params: {
  theCase: Case
  appealCase: AppealCase
  party: { defendantId?: string; civilClaimantId?: string }
  actor: User
  advocate?: ConfirmedAppealAdvocate
}): Partial<AppealEventLog> => {
  const { theCase, appealCase, party, actor, advocate } = params

  return {
    // Chosen here, not left to the database, so the mail to the advocate
    // this confirmation replaces can be queued against it by id.
    id: uuid(),
    caseId: theCase.id,
    appealCaseId: appealCase.id,
    eventType: AppealEventType.ADVOCATE_CONFIRMED,
    defendantId: party.defendantId,
    civilClaimantId: party.civilClaimantId,
    userRole: actor.role,
    userId: actor.id,
    nationalId: actor.nationalId,
    userName: actor.name,
    userTitle: actor.title,
    institutionName: actor.institution?.name,
    advocateName: advocate?.name ?? undefined,
    advocateNationalId: advocate?.nationalId ?? undefined,
    advocateEmail: advocate?.email ?? undefined,
  }
}

/**
 * The record of the court of appeals giving a party a deadline to file its
 * statement, or moving the deadline it had.
 *
 * The date itself lives on the appeal_statement_deadline row, which an
 * extension overwrites; the event keeps who did it and when, which the row
 * does not, and tells a first deadline from an extension, which the mails
 * word differently. As with the advocate confirmation, userRole is the
 * actor's own role: the deadline is an act of the court.
 */
export const buildStatementDeadlineEvent = (params: {
  theCase: Case
  appealCase: AppealCase
  party: AppealStatementParty
  actor: User
  extended: boolean
}): Partial<AppealEventLog> =>
  buildCourtPartyEvent({
    ...params,
    eventType: params.extended
      ? AppealEventType.STATEMENT_DEADLINE_EXTENDED
      : AppealEventType.STATEMENT_DEADLINE_SET,
  })

/**
 * The record of the court of appeals filing a party's statement on its
 * behalf, when the statement arrived outside the system.
 *
 * The same APPEAL_STATEMENT_SENT event the party itself would have written,
 * naming the party the same way, so everything that reads the event - the
 * deadline lock, the "skilað" line, the statement dates - sees no difference.
 * The actor snapshot is the court user's: the row says who filed it, the
 * party ids say for whom.
 */
export const buildStatementFiledEvent = (params: {
  theCase: Case
  appealCase: AppealCase
  party: AppealStatementParty
  actor: User
}): Partial<AppealEventLog> =>
  buildCourtPartyEvent({
    ...params,
    eventType: AppealEventType.APPEAL_STATEMENT_SENT,
  })

// An event of the court about one party: the party ids as given, the actor
// snapshot the court user's own.
const buildCourtPartyEvent = (params: {
  theCase: Case
  appealCase: AppealCase
  party: AppealStatementParty
  actor: User
  eventType: AppealEventType
}): Partial<AppealEventLog> => {
  const { theCase, appealCase, party, actor, eventType } = params

  return {
    caseId: theCase.id,
    appealCaseId: appealCase.id,
    eventType,
    defendantId: party.defendantId ?? undefined,
    civilClaimantId: party.civilClaimantId ?? undefined,
    userRole: actor.role,
    userId: actor.id,
    nationalId: actor.nationalId,
    userName: actor.name,
    userTitle: actor.title,
    institutionName: actor.institution?.name,
  }
}

/**
 * Whether an update puts a different advocate on a party than the one already
 * there.
 *
 * Only a field the update actually carries counts: a PATCH that leaves the
 * name out is not changing it, and one that repeats the same name is not
 * either.
 *
 * Used to take a confirmation back when the advocate under it changes. A
 * confirmation names a person, and the letter of appointment is signed and
 * dated from the event that confirmation wrote - so a row left confirmed under
 * a new name would print the new advocate over the old signatory and date.
 * The screen already makes the court confirm again; this is the same rule
 * where the screen cannot reach.
 */
export const namesADifferentAdvocate = (
  current: { name?: string | null; nationalId?: string | null },
  update: { name?: string | null; nationalId?: string | null },
): boolean =>
  (update.name !== undefined && update.name !== current.name) ||
  (update.nationalId !== undefined && update.nationalId !== current.nationalId)

export interface VerdictAppealDefender {
  name?: string
  nationalId?: string
  email?: string
  phoneNumber?: string
}

type VerdictAppealDefenderSource = Pick<
  Defendant,
  | 'defenderName'
  | 'defenderNationalId'
  | 'defenderEmail'
  | 'defenderPhoneNumber'
  | 'defenderChoice'
  | 'isDefenderChoiceConfirmed'
  | 'appealDefenderName'
  | 'appealDefenderNationalId'
  | 'appealDefenderEmail'
  | 'appealDefenderPhoneNumber'
  | 'isAppealDefenderWaived'
  | 'isAppealDefenderConfirmed'
>

type VerdictAppealDefendantMailSource = VerdictAppealDefenderSource &
  Pick<Defendant, 'nationalId' | 'name'>

// A column read from the database is null when it is empty, and a cleared
// form field may be saved as an empty string. Either is left out of what is
// sent, so both are read as undefined.
export const presentValue = (value?: string | null): string | undefined =>
  value || undefined

const namesVerdictAppealDefender = (defender: VerdictAppealDefender): boolean =>
  Boolean(
    defender.name ||
      defender.nationalId ||
      defender.email ||
      defender.phoneNumber,
  )

const namedDefenderOrNone = (
  defender: VerdictAppealDefender,
): VerdictAppealDefender | undefined =>
  namesVerdictAppealDefender(defender) ? defender : undefined

/**
 * The defender the court of appeals robot is told represents a defendant on
 * their verdict appeal. The robot is only ever told of a defender a court has
 * confirmed, and the court of appeals' own choice comes first:
 * - confirmed by the court of appeals, with counsel waived: no defender;
 * - confirmed by the court of appeals otherwise: the appeal defender columns;
 * - not confirmed by the court of appeals, whatever the appeal columns or the
 *   waiver hold: the district court's defender, when the district court has
 *   confirmed the choice, and no defender when it has not, or when the choice
 *   it confirmed is to have none. Waiving counsel leaves the defender columns
 *   as they were, so the choice is what says there is no defender.
 * A defender with nothing named, in whichever columns are read, is none.
 */
export const getVerdictAppealDefender = (
  defendant: VerdictAppealDefenderSource,
): VerdictAppealDefender | undefined => {
  if (defendant.isAppealDefenderConfirmed) {
    if (defendant.isAppealDefenderWaived) {
      return undefined
    }

    return namedDefenderOrNone({
      name: presentValue(defendant.appealDefenderName),
      nationalId: presentValue(defendant.appealDefenderNationalId),
      email: presentValue(defendant.appealDefenderEmail),
      phoneNumber: presentValue(defendant.appealDefenderPhoneNumber),
    })
  }

  if (
    !defendant.isDefenderChoiceConfirmed ||
    defendant.defenderChoice === DefenderChoice.WAIVE
  ) {
    return undefined
  }

  return namedDefenderOrNone({
    name: presentValue(defendant.defenderName),
    nationalId: presentValue(defendant.defenderNationalId),
    email: presentValue(defendant.defenderEmail),
    phoneNumber: presentValue(defendant.defenderPhoneNumber),
  })
}

// Whether an update changes what the court of appeals robot email on a
// defendant of a verdict appeal says about them: the defendant's own national
// id or name, or the defender it names (getVerdictAppealDefender) being someone
// else or reached differently. A waiver only counts once it is confirmed, which
// is when the defender it names goes away.
export const isVerdictAppealDefendantMailChanged = (
  oldDefendant: VerdictAppealDefendantMailSource,
  updatedDefendant: VerdictAppealDefendantMailSource,
): boolean => {
  const oldDefender = getVerdictAppealDefender(oldDefendant)
  const updatedDefender = getVerdictAppealDefender(updatedDefendant)

  return (
    presentValue(oldDefendant.nationalId) !==
      presentValue(updatedDefendant.nationalId) ||
    presentValue(oldDefendant.name) !== presentValue(updatedDefendant.name) ||
    oldDefender?.name !== updatedDefender?.name ||
    oldDefender?.nationalId !== updatedDefender?.nationalId ||
    oldDefender?.email !== updatedDefender?.email ||
    oldDefender?.phoneNumber !== updatedDefender?.phoneNumber
  )
}

/**
 * Whether an update to a defendant of a verdict appeal sends the court of
 * appeals robot the defendant again.
 * - The court of appeals confirming its choice of defender, or the waiver,
 *   always sends, even when the email reads as before: the confirmation is
 *   what makes it the court's record.
 * - The court taking its confirmation back sends nothing, whatever else the
 *   update changes. The email would fall back to the district court's
 *   defender, but the court is about to pick and confirm again, and the robot
 *   keeps what it was told until then.
 * While the court of appeals has confirmed nothing, the district court's
 * confirmation is held to the same:
 * - The district court confirming its choice always sends, even when the
 *   email reads as before - a confirmed choice of no defender has to replace
 *   a defender the robot was told of earlier.
 * - The district court's confirmation being taken back sends nothing. That is
 *   what a new choice made through the digital mailbox does. The robot is not
 *   told the defender is gone because of it; the next email, whatever sends
 *   it, names no defender until a court confirms one.
 * - Anything else sends when it changes what the email says.
 */
export const shouldResendVerdictAppealDefendantMail = (
  oldDefendant: VerdictAppealDefendantMailSource,
  updatedDefendant: VerdictAppealDefendantMailSource,
): boolean => {
  const wasConfirmed = Boolean(oldDefendant.isAppealDefenderConfirmed)
  const isConfirmed = Boolean(updatedDefendant.isAppealDefenderConfirmed)

  if (isConfirmed && !wasConfirmed) {
    return true
  }

  if (wasConfirmed && !isConfirmed) {
    return false
  }

  if (!isConfirmed) {
    const wasDistrictConfirmed = Boolean(oldDefendant.isDefenderChoiceConfirmed)
    const isDistrictConfirmed = Boolean(
      updatedDefendant.isDefenderChoiceConfirmed,
    )

    if (isDistrictConfirmed && !wasDistrictConfirmed) {
      return true
    }

    if (wasDistrictConfirmed && !isDistrictConfirmed) {
      return false
    }
  }

  return isVerdictAppealDefendantMailChanged(oldDefendant, updatedDefendant)
}

// Every confirmation recorded for one party, newest first.
const advocateConfirmedEvents = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  party: { defendantId?: string; civilClaimantId?: string },
): AppealEventLog[] =>
  (appealCase.appealEventLogs ?? [])
    .filter(
      (eventLog) =>
        eventLog.eventType === AppealEventType.ADVOCATE_CONFIRMED &&
        (party.defendantId
          ? eventLog.defendantId === party.defendantId
          : Boolean(party.civilClaimantId) &&
            eventLog.civilClaimantId === party.civilClaimantId),
    )
    .sort((a, b) => b.created.getTime() - a.created.getTime())

/**
 * The confirmation that currently stands for one party, which is what the
 * letter of appointment is written from: its signatory and its date.
 *
 * Only the latest matters to the letter. An advocate replaced later is
 * simply superseded, so the letter always reproduces the appointment in
 * force.
 */
export const latestAdvocateConfirmedEvent = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  party: { defendantId?: string; civilClaimantId?: string },
): AppealEventLog | undefined => advocateConfirmedEvents(appealCase, party)[0]

// An address alone counts: the court's mail recording an advocate goes out
// on an address alone, so whoever got it is somebody to tell later.
const namesAnAdvocate = (eventLog: AppealEventLog): boolean =>
  Boolean(
    eventLog.advocateName ||
      eventLog.advocateNationalId ||
      eventLog.advocateEmail,
  )

/**
 * Whether an earlier confirmation recorded an advocate with an address, which
 * is what it takes for a new confirmation to have somebody to tell.
 */
export const hasConfirmedAdvocateToTell = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  party: { defendantId?: string; civilClaimantId?: string },
): boolean =>
  advocateConfirmedEvents(appealCase, party).some(
    (eventLog) => eventLog.advocateEmail,
  )

const normalizeAddress = (address?: string): string | undefined =>
  address?.trim().toLowerCase()

/**
 * The advocate one of the party's confirmations took the place of, when there
 * is one to tell: the last advocate confirmed before it was somebody else,
 * and an address was recorded for them.
 *
 * The confirmation is named by its event id, so that a message handled late
 * still answers for the confirmation that queued it and not for whichever
 * came after.
 *
 * Nobody is returned when the confirmation names no advocate. The court then
 * recorded that the party has none, which is not one advocate taking over
 * from another. Such a confirmation is skipped when looking back as well, so
 * the advocate who stood before it is told once the party has an advocate
 * again.
 *
 * The same person is recognised by national id when both confirmations have
 * one, and by name otherwise - an advocate typed in by hand has no national
 * id. The same address is the same person too: a name typed in by hand gets
 * corrected, and nobody may be told at one address both that they were
 * recorded and that they were replaced. Confirming the same advocate again
 * after a correction therefore tells nobody.
 */
export const replacedAppealAdvocate = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  party: { defendantId?: string; civilClaimantId?: string },
  confirmationEventId: string,
): ConfirmedAppealAdvocate | undefined => {
  const confirmations = advocateConfirmedEvents(appealCase, party)
  const index = confirmations.findIndex(
    (eventLog) => eventLog.id === confirmationEventId,
  )
  const confirmation = confirmations[index]
  const previous = confirmations.slice(index + 1).find(namesAnAdvocate)

  if (
    !confirmation ||
    !namesAnAdvocate(confirmation) ||
    !previous?.advocateEmail
  ) {
    return undefined
  }

  const isSameAdvocate =
    normalizeAddress(confirmation.advocateEmail) ===
      normalizeAddress(previous.advocateEmail) ||
    (confirmation.advocateNationalId && previous.advocateNationalId
      ? confirmation.advocateNationalId === previous.advocateNationalId
      : // Two advocates with no name on record are not thereby the same.
        Boolean(confirmation.advocateName) &&
        confirmation.advocateName === previous.advocateName)

  return isSameAdvocate
    ? undefined
    : {
        name: previous.advocateName,
        nationalId: previous.advocateNationalId,
        email: previous.advocateEmail,
      }
}

// An APPEALED event for an appeal the party filed itself, outside the court
// record. Such an appellant has no decision = APPEAL row - they appealed
// because they postponed in court - so it must never be inferred from the
// decision rows that they did not appeal.
//
// Deliberately "not provably in court" rather than "is out of court". The
// appeal_event_log_appeal_origin_check constraint guarantees every APPEALED row
// has an origin, so in practice the two are the same test. The bias is kept
// because the failure modes are not symmetric: mistaking an out-of-court appeal
// for an in-court one lets reconciliation delete a real appeal and the filings
// made for it, while the reverse only leaves a stale appeal case behind for
// someone to clear up.
export const isOutOfCourtAppealEvent = (event: AppealEventLog): boolean =>
  event.eventType === AppealEventType.APPEALED &&
  event.appealOrigin !== AppealOrigin.IN_COURT

// Whether any party appealed outside the court record. Correcting the court
// record cannot remove such an appeal, so the appeal case must survive
// reconciliation even when no in-court appeal remains.
export const hasOutOfCourtAppeal = (events: AppealEventLog[]): boolean =>
  events.some(isOutOfCourtAppealEvent)

// Whether the user is an appellant of this appeal case, read from the APPEALED
// event log rather than the frozen appealed_by_national_id. Authorization keys
// on the *current* representative, so an appeal survives a defender swap:
//   - prosecution: a prosecution-side APPEALED event exists;
//   - indictment defence: the user is the current confirmed defender /
//     spokesperson of a party (defendant / civil claimant) that has an APPEALED
//     event;
//   - request-case defence: the user is the current defender of a defendant
//     with an APPEALED event (an event naming no defendant counts for all).
// This does not cover in-court ruling-order appeals - their live per-party
// withdrawal state is on the decision row (see userHasActiveInCourtAppeal),
// which the event log only catches up to on session confirmation.
export const userIsAppellant = (
  theCase: Pick<Case, 'type' | 'defendants' | 'civilClaimants'>,
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  user: User,
): boolean => {
  const appealedEvents = (appealCase.appealEventLogs ?? []).filter(
    (eventLog) => eventLog.eventType === AppealEventType.APPEALED,
  )

  if (appealedEvents.length === 0) {
    return false
  }

  if (isProsecutionUser(user)) {
    return appealedEvents.some((eventLog) =>
      prosecutionRoles.includes(eventLog.userRole),
    )
  }

  if (!isDefenceUser(user)) {
    return false
  }

  if (isRequestCase(theCase.type)) {
    // Request-case defence: the user must be the current defender of a
    // defendant the appeal was filed for. An event that names no defendant -
    // filed before appeals were recorded per defendant, or made in court -
    // stands for every defendant, so any current defender on the case.
    const ownDefendantIds = getRequestCaseDefenderDefendants(
      user.nationalId,
      theCase.defendants,
    ).map((defendant) => defendant.id)

    return appealedEvents.some(
      (eventLog) =>
        !prosecutionRoles.includes(eventLog.userRole) &&
        (eventLog.defendantId
          ? ownDefendantIds.includes(eventLog.defendantId)
          : ownDefendantIds.length > 0),
    )
  }

  // Indictment defence: the user must be the current confirmed representative
  // of a party (defendant / civil claimant) that appealed — district or court
  // of appeals confirmation. Resolving live against the case follows defender /
  // spokesperson reassignment. A prosecution event names a defendant too - the
  // one whose verdict the prosecution appealed - and that does not make the
  // defendant's defender an appellant.
  return appealedEvents.some((eventLog) => {
    if (prosecutionRoles.includes(eventLog.userRole)) {
      return false
    }

    if (eventLog.defendantId) {
      const defendants = theCase.defendants?.filter(
        (d) => d.id === eventLog.defendantId,
      )

      return Boolean(
        Defendant.isConfirmedDefenderOfDefendant(user.nationalId, defendants) ||
          Defendant.isConfirmedAppealDefenderOfDefendant(
            user.nationalId,
            defendants,
          ),
      )
    }

    if (eventLog.civilClaimantId) {
      const civilClaimants = theCase.civilClaimants?.filter(
        (c) => c.id === eventLog.civilClaimantId,
      )

      return Boolean(
        CivilClaimant.isConfirmedSpokespersonOfCivilClaimant(
          user.nationalId,
          civilClaimants,
        ) ||
          CivilClaimant.isConfirmedAppealSpokespersonOfCivilClaimant(
            user.nationalId,
            civilClaimants,
          ),
      )
    }

    return false
  })
}

// The national ids of the *current* representatives (defender / spokesperson)
// of the defence parties that appealed, taken from the APPEALED event log. Used
// to exclude the appellant from appeal notifications - the same "don't notify
// who just appealed" rule as before, but resolved to the current representative
// rather than a frozen national id, and covering every appellant when several
// parties appealed in court.
export const appellantRepresentativeNationalIds = (
  theCase: Case,
  appealCase: AppealCase,
): Set<string> => {
  const nationalIds = new Set<string>()

  for (const eventLog of appealCase.appealEventLogs ?? []) {
    // A prosecution verdict appeal names the defendant whose verdict it
    // appeals; that defendant's defender is the one to notify, not an
    // appellant.
    if (
      eventLog.eventType !== AppealEventType.APPEALED ||
      prosecutionRoles.includes(eventLog.userRole)
    ) {
      continue
    }

    if (eventLog.defendantId) {
      const defendant = theCase.defendants?.find(
        (d) => d.id === eventLog.defendantId,
      )
      if (defendant?.defenderNationalId) {
        nationalIds.add(defendant.defenderNationalId)
      }
    }

    if (eventLog.civilClaimantId) {
      const civilClaimant = theCase.civilClaimants?.find(
        (c) => c.id === eventLog.civilClaimantId,
      )
      if (civilClaimant?.spokespersonNationalId) {
        nationalIds.add(civilClaimant.spokespersonNationalId)
      }
    }
  }

  return nationalIds
}

// An appellant of a request case's appeal: the prosecution, or one defendant.
export interface RequestCaseAppellant {
  side: 'PROSECUTION' | 'DEFENCE'
  defendantId?: string
}

type RequestCaseAppealEvent = Pick<
  AppealEventLog,
  'eventType' | 'userRole' | 'defendantId' | 'created'
>

// Whether the latest of a party's APPEALED / APPEAL_WITHDRAWN events is the
// appeal. Where the two carry the same timestamp the withdrawal decides, so
// the answer does not depend on the order the events arrive in.
const isLatestEventAnAppeal = (eventLogs: RequestCaseAppealEvent[]) => {
  let latest: RequestCaseAppealEvent | undefined

  for (const eventLog of eventLogs) {
    if (
      eventLog.eventType !== AppealEventType.APPEALED &&
      eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWN
    ) {
      continue
    }

    const time = eventLog.created?.getTime() ?? 0
    const latestTime = latest?.created?.getTime() ?? 0

    if (
      !latest ||
      time > latestTime ||
      (time === latestTime &&
        eventLog.eventType === AppealEventType.APPEAL_WITHDRAWN)
    ) {
      latest = eventLog
    }
  }

  return latest?.eventType === AppealEventType.APPEALED
}

// Whether the prosecution's appeal of a request case's ruling stands: it
// appealed and has not withdrawn since.
export const isRequestCaseProsecutionAppealStanding = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): boolean =>
  isLatestEventAnAppeal(
    (appealCase.appealEventLogs ?? []).filter((eventLog) =>
      prosecutionRoles.includes(eventLog.userRole),
    ),
  )

// The defendants of a request case whose appeal of its ruling stands: the
// defence appealed for them and has not withdrawn for them since. A defence
// event that names no defendant was recorded before appeals were kept per
// defendant and stands for every defendant.
export const standingRequestCaseAppellantDefendantIds = (
  theCase: Pick<Case, 'defendants'>,
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): string[] => {
  const defenceEvents = (appealCase.appealEventLogs ?? []).filter(
    (eventLog) => !prosecutionRoles.includes(eventLog.userRole),
  )

  return (theCase.defendants ?? [])
    .filter((defendant) =>
      isLatestEventAnAppeal(
        defenceEvents.filter(
          (eventLog) =>
            !eventLog.defendantId || eventLog.defendantId === defendant.id,
        ),
      ),
    )
    .map((defendant) => defendant.id)
}

// Every appellant of a request case's appeal that still stands. The appeal
// case stands while any of them does.
export const standingRequestCaseAppellants = (
  theCase: Pick<Case, 'defendants'>,
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): RequestCaseAppellant[] => [
  ...(isRequestCaseProsecutionAppealStanding(appealCase)
    ? [{ side: 'PROSECUTION' as const }]
    : []),
  ...standingRequestCaseAppellantDefendantIds(theCase, appealCase).map(
    (defendantId) => ({ side: 'DEFENCE' as const, defendantId }),
  ),
]

// The standing appeals of a request case that the user may withdraw: the
// prosecution's for a prosecution user, and for a defender those of the
// defendants they defend. As with a ruling order appealed in court, each side
// withdraws only its own appeal, and a defender all of theirs at once.
export const userStandingRequestCaseAppeals = (
  theCase: Pick<Case, 'defendants'>,
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  user: User,
): RequestCaseAppellant[] => {
  if (isProsecutionUser(user)) {
    return isRequestCaseProsecutionAppealStanding(appealCase)
      ? [{ side: 'PROSECUTION' }]
      : []
  }

  if (!isDefenceUser(user)) {
    return []
  }

  const ownDefendantIds = getRequestCaseDefenderDefendants(
    user.nationalId,
    theCase.defendants,
  ).map((defendant) => defendant.id)

  return standingRequestCaseAppellantDefendantIds(theCase, appealCase)
    .filter((defendantId) => ownDefendantIds.includes(defendantId))
    .map((defendantId) => ({ side: 'DEFENCE', defendantId }))
}

// Whether the user may withdraw a case-level appeal (request case or dismissed
// indictment). On a request case each appellant withdraws its own appeal - the
// prosecution the prosecution's, a defender those of the defendants they
// defend - so the user must have a standing appeal of their own, which a party
// that already withdrew does not. On a dismissed indictment the user must be
// an appellant (userIsAppellant). Used by both the withdrawal guard and the
// case tables' cancel-appeal action so they stay in sync.
export const canWithdrawCaseLevelAppeal = (
  theCase: Pick<Case, 'type' | 'defendants' | 'civilClaimants'>,
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
  user: User,
): boolean => {
  if (isRequestCase(theCase.type)) {
    return userStandingRequestCaseAppeals(theCase, appealCase, user).length > 0
  }

  return userIsAppellant(theCase, appealCase, user)
}

const isAppealableDecision = (decision?: CaseAppealDecision | null) => {
  if (!decision) {
    return false
  }
  return [
    CaseAppealDecision.POSTPONE,
    CaseAppealDecision.NOT_APPLICABLE,
  ].includes(decision)
}

export interface CaseLevelAppealInfo {
  hasBeenAppealed?: boolean
  canBeAppealed?: boolean
  canProsecutorAppeal?: boolean
  canDefenderAppeal?: boolean
  appealDeadline?: Date
  isAppealDeadlineExpired?: boolean
}

// The prosecution's in-court appeal decision + announcement on a request case:
// the case-level appeal_decision row (ruling_file_id NULL) of the prosecutor.
export const caseLevelAppealDecisionRow = (
  theCase: Case,
  partyRole: AppealDecisionPartyRole,
) =>
  theCase.appealDecisions?.find(
    (decision) => !decision.rulingFileId && decision.partyRole === partyRole,
  )

// The in-court appeal decision of each defendant of a request case, keyed by
// defendant. A legacy collective decision stands for every defendant without a
// row of its own (see getRequestCaseDefendantAppealDecision).
export const requestCaseDefendantAppealDecisions = (
  theCase: Pick<Case, 'defendants' | 'appealDecisions'>,
): { defendantId: string; decision?: CaseAppealDecision | null }[] =>
  (theCase.defendants ?? []).map((defendant) => ({
    defendantId: defendant.id,
    decision: getRequestCaseDefendantAppealDecision(
      theCase.appealDecisions,
      defendant.id,
    )?.decision,
  }))

// The defendants of a request case whose in-court decision leaves them a right
// to appeal outside the court record (they took the statutory time, or no
// decision applied).
export const requestCaseAppealableDefendantIds = (
  theCase: Pick<Case, 'defendants' | 'appealDecisions'>,
): string[] =>
  requestCaseDefendantAppealDecisions(theCase)
    .filter(({ decision }) => isAppealableDecision(decision))
    .map(({ defendantId }) => defendantId)

// The parties that appealed a request case's ruling in court: the prosecution
// when its decision is APPEAL, and each defendant whose decision is APPEAL -
// one appellant per defendant, as the defence appeals per defendant.
export const requestCaseInCourtAppellants = (
  theCase: Pick<Case, 'defendants' | 'appealDecisions'>,
): InCourtAppellant[] => {
  const appellants: InCourtAppellant[] = []

  if (
    theCase.appealDecisions?.find(
      (decision) =>
        !decision.rulingFileId &&
        decision.partyRole === AppealDecisionPartyRole.PROSECUTOR,
    )?.decision === CaseAppealDecision.APPEAL
  ) {
    appellants.push({ appellantRole: UserRole.PROSECUTOR })
  }

  for (const defendantId of getRequestCaseInCourtAppellantDefendantIds(
    theCase.appealDecisions,
    theCase.defendants,
  )) {
    appellants.push({ appellantRole: UserRole.DEFENDER, defendantId })
  }

  return appellants
}

// Who may still appeal a request case's ruling outside the court record. The
// defence decides per defendant: a defender may appeal when a defendant they
// defend may. Without a defence user - the court, the prosecution, the case
// tables' summary - the defence may appeal when any defendant may.
export const getRequestCaseLevelAppealInfo = (
  theCase: Case,
  user?: User,
): CaseLevelAppealInfo => {
  const { rulingDate, isCompletedWithoutRuling } = theCase
  const prosecutorAppealDecision = caseLevelAppealDecisionRow(
    theCase,
    AppealDecisionPartyRole.PROSECUTOR,
  )?.decision
  const defendantDecisions = requestCaseDefendantAppealDecisions(theCase)
  const { appealState } = theCase.appealCase ?? {}

  if (!rulingDate) {
    return {}
  }

  const didProsecutorAcceptInCourt =
    prosecutorAppealDecision === CaseAppealDecision.ACCEPT
  const didAllDefendantsAcceptInCourt =
    defendantDecisions.length > 0 &&
    defendantDecisions.every(
      ({ decision }) => decision === CaseAppealDecision.ACCEPT,
    )
  const didAllAcceptInCourt =
    didProsecutorAcceptInCourt && didAllDefendantsAcceptInCourt

  const userDefendantIds =
    user && isDefenceUser(user)
      ? getRequestCaseDefenderDefendants(
          user.nationalId,
          theCase.defendants,
        ).map((defendant) => defendant.id)
      : undefined
  const appealableDefendantIds = requestCaseAppealableDefendantIds(theCase)

  const hasBeenAppealed = Boolean(appealState) && !didAllAcceptInCourt
  const canBeAppealed = Boolean(
    !hasBeenAppealed &&
      !isCompletedWithoutRuling &&
      (appealableDefendantIds.length > 0 ||
        isAppealableDecision(prosecutorAppealDecision)),
  )
  const canProsecutorAppeal =
    canBeAppealed && isAppealableDecision(prosecutorAppealDecision)
  const canDefenderAppeal =
    canBeAppealed &&
    appealableDefendantIds.some(
      (defendantId) =>
        !userDefendantIds || userDefendantIds.includes(defendantId),
    )
  const appealDeadline = getAppealDeadlineDate(rulingDate)
  const isAppealDeadlineExpired = Date.now() >= appealDeadline.getTime()

  return {
    hasBeenAppealed,
    canBeAppealed,
    canProsecutorAppeal,
    canDefenderAppeal,
    appealDeadline,
    isAppealDeadlineExpired,
  }
}

export const getIndictmentCaseLevelAppealInfo = (
  theCase: Case,
): CaseLevelAppealInfo => {
  if (
    theCase.indictmentRulingDecision !==
      CaseIndictmentRulingDecision.DISMISSAL ||
    !theCase.rulingDate
  ) {
    return {}
  }

  const { appealState } = theCase.appealCase ?? {}
  const hasBeenAppealed = Boolean(appealState)
  const canBeAppealed = !hasBeenAppealed
  const appealDeadline = getAppealDeadlineDate(theCase.rulingDate)
  const isAppealDeadlineExpired = Date.now() >= appealDeadline.getTime()

  return {
    hasBeenAppealed,
    canBeAppealed,
    canProsecutorAppeal: canBeAppealed,
    canDefenderAppeal: canBeAppealed,
    appealDeadline,
    isAppealDeadlineExpired,
  }
}

export const getCaseLevelAppealInfo = (
  theCase: Case,
  user?: User,
): CaseLevelAppealInfo => {
  return isRequestCase(theCase.type)
    ? getRequestCaseLevelAppealInfo(theCase, user)
    : getIndictmentCaseLevelAppealInfo(theCase)
}

// Whether the court of appeals robot can be sent a case file of a verdict
// appeal: a case-level file with a document in S3. The district court verdict
// has usually been delivered to the district court when the case was
// completed, so a file stored in court counts as well as one stored in RVG.
const isDeliverableVerdictAppealFile = (file: CaseFile): boolean =>
  file.isKeyAccessible &&
  !file.rulingFileId &&
  (file.state === CaseFileState.STORED_IN_RVG ||
    file.state === CaseFileState.STORED_IN_COURT)

// The party a verdict appeal statement file belongs to. Prosecution files name
// no party, the same way the prosecution's statement event does.
const caseFileParty = (
  file: Pick<CaseFile, 'defendantId' | 'civilClaimantId'>,
): AppealStatementParty => ({
  defendantId: file.defendantId,
  civilClaimantId: file.civilClaimantId,
})

// The parties that have filed their statement in a verdict appeal, a party
// once for each of its filing events. A party counts only if
// hasFiledAppealStatement agrees, so a legacy defender event naming no party
// does not make the prosecution a filer.
const filedStatementParties = (
  appealCase: Pick<AppealCase, 'appealEventLogs'>,
): AppealStatementParty[] => {
  const eventLogs = appealCase.appealEventLogs ?? []
  const parties: AppealStatementParty[] = []

  for (const eventLog of eventLogs) {
    if (eventLog.eventType !== AppealEventType.APPEAL_STATEMENT_SENT) {
      continue
    }

    const party: AppealStatementParty = {
      defendantId: eventLog.defendantId,
      civilClaimantId: eventLog.civilClaimantId,
    }

    if (hasFiledAppealStatement(eventLogs, party)) {
      parties.push(party)
    }
  }

  return parties
}

/**
 * The documents of a verdict appeal the court of appeals is sent once it has
 * registered its case number: the áfrýjunaryfirlýsingar and what was filed with
 * them, the district court verdict, the statements (greinargerðir) of the
 * parties that have already filed theirs, and the files the public prosecution
 * office has sent in the appeal. A statement still being prepared is sent when
 * its party files it, and a file the office sends later is sent when it is
 * uploaded.
 *
 * A declaration is uploaded before its appeal is registered, so one whose
 * registration failed is left on the case with no appeal behind it. Only the
 * declarations of defendants whose own appeal stands are sent.
 */
export const getVerdictAppealFilesForCourtOfAppeals = (
  theCase: Case,
  appealCase: AppealCase,
): CaseFile[] => {
  const appellantIds = standingVerdictAppellantIds(appealCase)
  // The statement files are the ones the party's own filing sends, so both
  // paths to the court of appeals pick the same files. The case's file order
  // is kept, and each file is returned once.
  const filedStatementFileIds = new Set(
    filedStatementParties(appealCase).flatMap((party) =>
      getVerdictAppealStatementFilesOfParty(theCase, party).map(
        (file) => file.id,
      ),
    ),
  )

  return (theCase.caseFiles ?? []).filter((file) => {
    if (filedStatementFileIds.has(file.id)) {
      return true
    }

    if (!file.category || !isDeliverableVerdictAppealFile(file)) {
      return false
    }

    if (verdictAppealDeclarationFileCategories.includes(file.category)) {
      return Boolean(
        file.defendantId && appellantIds.includes(file.defendantId),
      )
    }

    if (prosecutionVerdictAppealCaseFileCategories.includes(file.category)) {
      return true
    }

    return file.category === CaseFileCategory.RULING
  })
}

/**
 * The statement (greinargerð) of one party to a verdict appeal and what was
 * filed with it. The prosecution is the party naming no defendant or civil
 * claimant, and its files are in the prosecution categories; a defence party's
 * are in the defence categories and name it.
 */
export const getVerdictAppealStatementFilesOfParty = (
  theCase: Case,
  party: AppealStatementParty,
): CaseFile[] => {
  const categories =
    party.defendantId || party.civilClaimantId
      ? [
          CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
        ]
      : [
          CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
          CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
        ]

  return (theCase.caseFiles ?? []).filter(
    (file) =>
      file.category &&
      categories.includes(file.category) &&
      isDeliverableVerdictAppealFile(file) &&
      isSameAppealStatementParty(caseFileParty(file), party),
  )
}

/**
 * The time the court of appeals robot is told a case file was sent. A verdict
 * appeal statement, and what was filed with it, was sent when its party filed
 * the statement: the earliest APPEAL_STATEMENT_SENT event of that party, as
 * the statement locks at the first filing. Every other file was sent when it
 * was uploaded. Undefined for a statement file whose party has not filed.
 */
export const getCaseFileDateSentToCourtOfAppeals = (
  appealCase: Pick<AppealCase, 'appealType' | 'appealEventLogs'>,
  file: Pick<
    CaseFile,
    'category' | 'created' | 'defendantId' | 'civilClaimantId'
  >,
): Date | undefined => {
  if (
    appealCase.appealType !== AppealCaseType.VERDICT ||
    !file.category ||
    !verdictAppealStatementFileCategories.includes(file.category)
  ) {
    return file.created
  }

  const eventsInOrder = [...(appealCase.appealEventLogs ?? [])].sort(
    (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime(),
  )

  const filedEvent = findFiledAppealStatementEvent(
    eventsInOrder,
    caseFileParty(file),
  )

  return filedEvent?.created ? new Date(filedEvent.created) : undefined
}

/**
 * The áfrýjunaryfirlýsing of one defendant and what was filed with it. The
 * files are uploaded before the appeal is registered, so they count as filed
 * once the defendant's APPEALED event is written.
 */
export const getVerdictAppealDeclarationFilesOfDefendant = (
  theCase: Case,
  defendantId: string,
): CaseFile[] =>
  (theCase.caseFiles ?? []).filter(
    (file) =>
      file.category &&
      verdictAppealDeclarationFileCategories.includes(file.category) &&
      file.defendantId === defendantId &&
      isDeliverableVerdictAppealFile(file),
  )

/**
 * The date the appeal summons (áfrýjunarstefna) of a verdict appeal was
 * issued, for the court of appeals: the earliest date the public prosecutor
 * confirmed a summons that has been sent to the court of appeals. Undefined
 * when no summons has been both confirmed and sent.
 */
export const getVerdictAppealSummonsIssuedDate = (
  appealCase: Pick<AppealCase, 'appealSummonses'>,
): Date | undefined =>
  (appealCase.appealSummonses ?? []).reduce<Date | undefined>(
    (earliest, summons) => {
      if (!summons.confirmedDate || !summons.sentToCourtOfAppealsDate) {
        return earliest
      }

      const confirmedDate = new Date(summons.confirmedDate)

      return earliest && earliest.getTime() <= confirmedDate.getTime()
        ? earliest
        : confirmedDate
    },
    undefined,
  )

// The values of one grant of a statement deadline, as the message queued
// for the grant carries them.
export interface StatementDeadlineGrant {
  extended?: boolean
  deadline?: Date
  grantedDate?: Date
}

/**
 * What the court of appeals robot is told about a statement deadline
 * (greinargerðarfrestur) granted in a verdict appeal.
 *
 * The values of the grant, when the message carries them, win over the row:
 * the row may have been extended again by the time the message is delivered.
 * A message without them tells of the deadline as a first one: not extended,
 * granted when the row was created, with the deadline the row holds. Should a
 * message say it is an extension without its dates, the row's last change and
 * deadline stand in.
 *
 * A party that is no longer on the case is still named as a defendant or a
 * civil claimant, with no name or national id.
 */
export const getVerdictAppealStatementDeadlineForCourtOfAppeals = (
  theCase: Case,
  statementDeadline: AppealStatementDeadline,
  grant: StatementDeadlineGrant = {},
): VerdictAppealStatementDeadline => {
  const party = statementDeadline.defendantId
    ? {
        grantedTo: 'Ákærði' as const,
        person: theCase.defendants?.find(
          (defendant) => defendant.id === statementDeadline.defendantId,
        ),
      }
    : statementDeadline.civilClaimantId
    ? {
        grantedTo: 'Brotaþoli' as const,
        person: theCase.civilClaimants?.find(
          (civilClaimant) =>
            civilClaimant.id === statementDeadline.civilClaimantId,
        ),
      }
    : { grantedTo: 'Ákæruvaldið' as const, person: undefined }

  const extended = grant.extended ?? false

  return {
    id: statementDeadline.id,
    grantedTo: party.grantedTo,
    name: presentValue(party.person?.name),
    nationalId: presentValue(party.person?.nationalId),
    grantedDate:
      grant.grantedDate ??
      (extended ? statementDeadline.modified : statementDeadline.created),
    deadline: grant.deadline ?? statementDeadline.deadline,
    extended,
  }
}
