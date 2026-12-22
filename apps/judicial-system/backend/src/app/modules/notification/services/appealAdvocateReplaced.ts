import { DEFENDER_INDICTMENT_CASE_ROUTE } from '@judicial/judicial-system/consts'

import { getAppealCaseNumberOrPlaceholder } from '../../../formatters/generatedPdfs/appealAppointmentLetterPdf'
import { replacedAppealAdvocate } from '../../appeal-case/appealCase.helpers'
import { Case, CivilClaimant, Defendant } from '../../repository'
import { COURT_OF_APPEALS_NAME } from './appealAdvocateAssigned'

/**
 * The mail the court of appeals sends an advocate it had confirmed on an
 * appeal once it confirms another in their place - a defender, a claimant's
 * réttargæslumaður or a claimant's lögmaður alike. Without it the advocate
 * replaced simply loses the case and is never told.
 *
 * Shared by the defendant and civil claimant notification services, as the
 * mail that records an advocate is: the two are one message.
 */
export const appealAdvocateReplacedSubject = (
  appealCaseNumber?: string | null,
) =>
  `Niðurfelling skipunar í máli ${getAppealCaseNumberOrPlaceholder(
    appealCaseNumber,
  )}`

/**
 * The sentence that revokes the appointment, and a link to the case overview
 * for an advocate who can still open it.
 */
export const appealAdvocateReplacedBody = (
  appealCaseNumber?: string | null,
  caseUrl?: string,
) => {
  const revocation = `${COURT_OF_APPEALS_NAME} hefur fellt úr gildi skipun í máli ${getAppealCaseNumberOrPlaceholder(
    appealCaseNumber,
  )}.`

  if (!caseUrl) {
    return revocation
  }

  return `${revocation}<br/><br/>Yfirlit málsins má nálgast á <a href="${caseUrl}">Réttarvörslugátt</a>.`
}

// Whether the advocate still acts for somebody on the case: at the district
// court, whose part of the case stays theirs to read, or on the appeal for
// another party than the one they were replaced for.
const stillHasTheCase = (theCase: Case, nationalId: string): boolean =>
  Boolean(
    Defendant.isConfirmedDefenderOnCase(nationalId, theCase.defendants) ||
      CivilClaimant.isConfirmedSpokespersonOfCivilClaimant(
        nationalId,
        theCase.civilClaimants,
      ) ||
      CivilClaimant.isConfirmedAppealSpokespersonOfCivilClaimant(
        nationalId,
        theCase.civilClaimants,
      ),
  )

export interface AppealAdvocateReplacedMail {
  subject: string
  html: string
  recipientName?: string
  recipientEmail: string
  skipTail: boolean
}

/**
 * The mail for the advocate the given confirmation of the party replaced, or
 * nothing when that confirmation replaced nobody.
 *
 * An advocate left with no access gets no link at all, so the closing line
 * that points every other mail at the portal is left off too.
 */
export const appealAdvocateReplacedMail = (
  theCase: Case,
  party: { defendantId?: string; civilClaimantId?: string },
  confirmationEventId: string | undefined,
  clientUrl: string,
): AppealAdvocateReplacedMail | undefined => {
  const replaced =
    theCase.verdictAppealCase && confirmationEventId
      ? replacedAppealAdvocate(
          theCase.verdictAppealCase,
          party,
          confirmationEventId,
        )
      : undefined

  if (!replaced?.email) {
    return undefined
  }

  const appealCaseNumber = theCase.verdictAppealCase?.appealCaseNumber
  const caseUrl =
    replaced.nationalId && stillHasTheCase(theCase, replaced.nationalId)
      ? `${clientUrl}${DEFENDER_INDICTMENT_CASE_ROUTE}/${theCase.id}`
      : undefined

  return {
    subject: appealAdvocateReplacedSubject(appealCaseNumber),
    html: appealAdvocateReplacedBody(appealCaseNumber, caseUrl),
    recipientName: replaced.name ?? undefined,
    recipientEmail: replaced.email,
    skipTail: !caseUrl,
  }
}
