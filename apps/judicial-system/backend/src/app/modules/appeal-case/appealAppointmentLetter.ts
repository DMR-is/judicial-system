import { resolveAppealCaseName } from '@judicial/judicial-system/formatters'
import { AppealCaseState } from '@judicial/judicial-system/types'

import {
  AppealAppointmentKind,
  type AppealAppointmentLetter,
  getCourtNameInGenitive,
  NOT_RECORDED,
} from '../../formatters'
import {
  AppealSummons,
  Case,
  CivilClaimant,
  Defendant,
  User,
} from '../repository'
import { latestAdvocateConfirmedEvent } from './appealCase.helpers'

/** How the letter lists someone in its copy line: name, then what they are. */
const recipient = (name?: string | null, title?: string | null) =>
  name ? [name, title].filter(Boolean).join(' ') : undefined

/**
 * Who is copied on the letter.
 *
 * The prosecution always is. A verdict appeal is prosecuted by the public
 * prosecution office, so until an appeal prosecutor is assigned the reviewer
 * who handled the indictment is the prosecutor in the case, and is who the
 * court writes to.
 *
 * A spokesperson's letter also copies the defender of each of the accused -
 * their client is on the other side of the claim the spokesperson pursues, so
 * they have to know who it is. A defender's letter copies the prosecution
 * alone.
 *
 * Every party gets a line whether or not the case names anyone for it: one
 * that does not says so. Named recipients appear once each - a lawyer acting
 * for several co-accused is routine - but an unnamed party is counted, not
 * collapsed, because the line stands for the party rather than the person.
 *
 * The line itself is what tells two named entries apart, not the national id
 * behind it: the id is recorded only for an advocate picked out of the lawyer
 * register, so keying on it would let the same lawyer through twice when one
 * of the two was typed in by hand. Two different lawyers sharing a name and
 * title would print identical lines anyway, so collapsing them loses a reader
 * nothing.
 */
const getCopyRecipients = (
  theCase: Case,
  kind: AppealAppointmentKind,
): string[] => {
  const prosecutor: User | undefined =
    theCase.appealProsecutor ?? theCase.indictmentReviewer

  const parties = [recipient(prosecutor?.name, prosecutor?.title)]

  if (kind === AppealAppointmentKind.SPOKESPERSON) {
    parties.push(
      ...(theCase.defendants ?? []).map((defendant) =>
        defendant.isAppealDefenderConfirmed && !defendant.isAppealDefenderWaived
          ? recipient(defendant.appealDefenderName, 'lögmaður')
          : undefined,
      ),
    )
  }

  const seen = new Set<string>()

  return parties.flatMap((party) => {
    if (!party) {
      return [NOT_RECORDED]
    }

    if (seen.has(party)) {
      return []
    }

    seen.add(party)

    return [party]
  })
}

/**
 * The áfrýjunarstefna the letter refers to. The letter states when the appeal
 * was lodged, which is the date the prosecution confirmed the summons, and
 * names the case as that summons does.
 *
 * A defender's letter is about one of the accused, so it wants the summons
 * issued against them, and the newest confirmed one stands: a summons that is
 * corrected is confirmed again, and a second one naming the same person
 * replaces the first.
 *
 * A spokesperson's letter is about the case, so it wants the summons the
 * appeal was first lodged with: the earliest confirmed one. That way the
 * letter does not change when a summons against another of the accused is
 * confirmed later.
 */
export const getAppealSummons = (
  appealSummonses: AppealSummons[],
  defendantId?: string,
): AppealSummons | undefined => {
  let found: AppealSummons | undefined
  let foundDate: Date | undefined

  for (const summons of appealSummonses) {
    const { confirmedDate } = summons

    if (
      !confirmedDate ||
      (defendantId &&
        !summons.defendants?.some((row) => row.defendantId === defendantId))
    ) {
      continue
    }

    if (
      !foundDate ||
      (defendantId ? confirmedDate > foundDate : confirmedDate < foundDate)
    ) {
      found = summons
      foundDate = confirmedDate
    }
  }

  return found
}

/**
 * Everything the letter of appointment prints, read off the case.
 *
 * Returns undefined when there is no letter to write, which is a state the
 * screen offering it is supposed to prevent but the route cannot assume: no
 * verdict appeal, no advocate confirmed for this party, or no record of the
 * court confirming one. The letter is signed and dated by whoever confirmed
 * the advocate, and the party row keeps neither, so without that event there
 * is nothing to sign.
 *
 * A civil claimant who engaged a lawyer of their own gets no letter either. A
 * réttargæslumaður is appointed by the court; a lögmaður is hired by the
 * claimant, and the court does not appoint what it did not choose.
 */
export const buildAppealAppointmentLetter = (params: {
  theCase: Case
  defendant?: Defendant
  civilClaimant?: CivilClaimant
  /** The advocate's firm, which only the lawyer register knows. */
  advocatePractice?: string | null
  /** The confirmed summonses of the appeal, which the case does not carry. */
  appealSummonses?: AppealSummons[]
}): AppealAppointmentLetter | undefined => {
  const {
    theCase,
    defendant,
    civilClaimant,
    advocatePractice,
    appealSummonses = [],
  } = params

  const appealCase = theCase.verdictAppealCase

  // The row persists after withdrawal, and is reused if someone re-appeals
  // inside the deadline, so its presence alone does not mean an appeal stands.
  // The screen stops offering the letter at the same point.
  if (!appealCase || appealCase.appealState === AppealCaseState.WITHDRAWN) {
    return undefined
  }

  let kind: AppealAppointmentKind
  let advocateName: string | undefined

  if (defendant) {
    // The waiver is its own field, and the API takes it without touching the
    // defender's name or the confirmation, so a defendant who asked for no
    // defender can still carry a confirmed, named one. There is nobody to
    // appoint, whatever the row says.
    if (
      !defendant.isAppealDefenderConfirmed ||
      defendant.isAppealDefenderWaived
    ) {
      return undefined
    }

    kind = AppealAppointmentKind.DEFENDER
    advocateName = defendant.appealDefenderName
  } else if (civilClaimant) {
    if (
      !civilClaimant.isAppealSpokespersonConfirmed ||
      civilClaimant.appealSpokespersonIsLawyer
    ) {
      return undefined
    }

    kind = AppealAppointmentKind.SPOKESPERSON
    advocateName = civilClaimant.appealSpokespersonName
  } else {
    return undefined
  }

  if (!advocateName) {
    return undefined
  }

  const confirmation = latestAdvocateConfirmedEvent(appealCase, {
    defendantId: defendant?.id,
    civilClaimantId: civilClaimant?.id,
  })

  if (!confirmation?.userName) {
    return undefined
  }

  const appealSummons = getAppealSummons(appealSummonses, defendant?.id)

  return {
    kind,
    advocateName,
    advocatePractice,
    // The court appoints under the name it gave the appeal. Until it gives
    // one, the title and the date come from the same summons. Each summons
    // keeps the case name it was confirmed with, while the one on the appeal
    // case follows whichever summons was edited last. A summons without a
    // name falls back to the appeal case, and older appeals to every accused
    // in the case, declined into the dative that follows "gegn".
    caseName: resolveAppealCaseName(
      appealCase.courtOfAppealsCaseName?.trim() ||
        appealSummons?.caseName?.trim() ||
        appealCase.caseName,
      (theCase.defendants ?? []).map((d) => d.name),
      { decline: true },
    ),
    defendantNames: (theCase.defendants ?? [])
      .map((d) => d.name)
      .filter((name): name is string => Boolean(name)),
    courtName: getCourtNameInGenitive(theCase.court?.name),
    courtCaseNumber: theCase.courtCaseNumber ?? '',
    appealCaseNumber: appealCase.appealCaseNumber,
    appealSummonsDate: appealSummons?.confirmedDate,
    appointedBy: {
      name: confirmation.userName,
      title: confirmation.userTitle,
      // Only the court of appeals confirms an advocate on appeal, so an event
      // that does not record the court still names it.
      institution: confirmation.institutionName || 'Landsréttur',
    },
    appointedDate: confirmation.created,
    copyTo: getCopyRecipients(theCase, kind),
  }
}
