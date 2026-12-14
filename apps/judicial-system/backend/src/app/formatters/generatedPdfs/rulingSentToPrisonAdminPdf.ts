import PDFDocument from 'pdfkit'

import {
  formatDate,
  formatNationalId,
} from '@judicial/judicial-system/formatters'
import {
  DefendantEventType,
  isAppealVerdictInEffect,
  ServiceRequirement,
  VerdictAppealDecision,
} from '@judicial/judicial-system/types'

import { getLatestAppealVerdict } from '../../modules/appeal-verdict/getLatestAppealVerdict'
import {
  AppealVerdict,
  Case,
  Defendant,
  DefendantEventLog,
  Verdict,
} from '../../modules/repository'
import {
  addEmptyLines,
  addLargeHeading,
  addMediumCenteredText,
  addNormalPlusText,
  setTitle,
} from '../pdfHelpers'

type SentToPrisonAdminDefendant = Pick<Defendant, 'name' | 'nationalId'> & {
  verdict?: Pick<
    Verdict | AppealVerdict,
    'serviceRequirement' | 'serviceDate' | 'appealDecision'
  >
}

const createSentToPrisonAdminPdf = ({
  courtName,
  rulingDate,
  caseNumber,
  sentToPrisonAdminDate,
  reviewDate,
  reviewerName,
  defendants,
}: {
  courtName?: string
  rulingDate?: Date
  caseNumber?: string
  sentToPrisonAdminDate?: Date
  reviewDate?: Date
  reviewerName?: string
  defendants: SentToPrisonAdminDefendant[]
}): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: 70,
      bottom: 70,
      left: 70,
      right: 70,
    },
    bufferPages: true,
  })

  const sinc: Uint8Array[] = []

  doc.on('data', (chunk) => sinc.push(chunk))

  setTitle(doc, 'Dómur til fullnustu')

  addLargeHeading(doc, 'Dómur til fullnustu'.toUpperCase(), 'Times-Bold')

  doc.moveDown(1.5)

  addMediumCenteredText(doc, courtName || '', 'Times-Bold')
  addMediumCenteredText(
    doc,
    `Dómsuppkvaðning ${formatDate(rulingDate)}`,
    'Times-Bold',
  )
  doc.moveDown(0.5)

  addMediumCenteredText(doc, `Mál nr. ${caseNumber || ''}`, 'Times-Bold')

  doc.moveDown(1.5)

  addMediumCenteredText(
    doc,
    `Sent til fullnustu ${formatDate(sentToPrisonAdminDate)}`,
    'Times-Bold',
  )

  addEmptyLines(doc, 2)

  const signatureDateText = `Dagsetning áritunar: `
  // Blank rather than "undefined" when no review was recorded, as when a
  // served verdict is sent before the public prosecution decides on it
  const signatureDate = formatDate(reviewDate) ?? ''

  const reviewedByText = 'Yfirlestur: '
  const reviewerNameText = reviewerName || ''

  // Measure text widths
  doc.font('Times-Bold').fontSize(12)
  const signatureDateTextWidth = doc.widthOfString(signatureDateText)
  const reviewedByTextWidth = doc.widthOfString(reviewedByText)

  doc.font('Times-Roman').fontSize(12)
  const signatureDateWidth = doc.widthOfString(signatureDate)
  const reviewerNameTextWidth = doc.widthOfString(reviewerNameText)

  // Calculate left and right lengths
  const totalTextWidth =
    signatureDateTextWidth +
    signatureDateWidth +
    reviewedByTextWidth +
    reviewerNameTextWidth

  // Add left-aligned text
  addNormalPlusText(doc, signatureDateText, 'Times-Bold', true)
  addNormalPlusText(doc, signatureDate, 'Times-Roman', true)

  // Get starting x position for right-aligned text
  const startX = doc.page.width - doc.page.margins.left - totalTextWidth

  // Add right-aligned text
  doc
    .font('Times-Bold')
    .text(reviewedByText, startX, doc.y, { continued: true })
  doc.font('Times-Roman').text(reviewerNameText)

  addEmptyLines(doc, 5)

  defendants.forEach((defendant, index) => {
    const { verdict } = defendant
    const isServiceRequired =
      verdict?.serviceRequirement === ServiceRequirement.REQUIRED

    const verdictServiceDateText =
      isServiceRequired && verdict?.serviceDate
        ? (formatDate(verdict.serviceDate) as string)
        : verdict?.serviceRequirement === ServiceRequirement.NOT_APPLICABLE
        ? 'Dómfelldi var viðstaddur dómsuppkvaðningu'
        : verdict?.serviceRequirement === ServiceRequirement.NOT_REQUIRED
        ? 'Birting dóms ekki þörf'
        : 'Óþekkt'

    const defendantVerdictAppealDecisionText =
      verdict?.appealDecision === VerdictAppealDecision.ACCEPT
        ? 'Unir dómi'
        : verdict?.appealDecision === VerdictAppealDecision.POSTPONE
        ? 'Tekur áfrýjunarfrest'
        : 'Óþekkt'

    addNormalPlusText(doc, 'Dómþoli: ', 'Times-Bold', true)
    addNormalPlusText(doc, defendant.name || '', 'Times-Roman', true)

    if (defendant.nationalId) {
      const formattedNationalId = formatNationalId(defendant.nationalId)
      addNormalPlusText(doc, `, kt. ${formattedNationalId}`, 'Times-Roman')
      addEmptyLines(doc, 1)
    } else {
      addEmptyLines(doc, 2)
    }

    addNormalPlusText(doc, 'Dómur birtur: ', 'Times-Bold', true)
    addNormalPlusText(doc, verdictServiceDateText, 'Times-Roman')

    addEmptyLines(doc)

    addNormalPlusText(doc, 'Ákvörðun dómþola: ', 'Times-Bold', true)
    addNormalPlusText(doc, defendantVerdictAppealDecisionText, 'Times-Roman')

    addEmptyLines(doc)

    addNormalPlusText(doc, 'Ákvörðun saksóknara: ', 'Times-Bold', true)
    // Sending to enforcement means the public prosecution lets the verdict
    // stand, whether or not it recorded a decision on it first
    addNormalPlusText(doc, 'Unir dómi', 'Times-Roman')

    if (index < defendants.length - 1) {
      addEmptyLines(doc, 3)
      addNormalPlusText(doc, '_________________', 'Times-Roman')
      addEmptyLines(doc, 3)
    }
  })

  doc.end()

  return new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(sinc))),
  )
}

const getDefendantsEventLogs = (defendants: Defendant[] | undefined) =>
  defendants?.flatMap((defendant) => defendant.eventLogs || [])

export const createRulingSentToPrisonAdminPdf = (
  theCase: Case,
): Promise<Buffer> => {
  const defendantsEventLogs = getDefendantsEventLogs(theCase.defendants)

  return createSentToPrisonAdminPdf({
    courtName: theCase.court?.name,
    rulingDate: theCase.rulingDate,
    caseNumber: theCase.courtCaseNumber,
    sentToPrisonAdminDate: DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.SENT_TO_PRISON_ADMIN,
      defendantsEventLogs,
    ),
    reviewDate: DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.INDICTMENT_REVIEWED,
      defendantsEventLogs,
    ),
    reviewerName: theCase.indictmentReviewer?.name,
    defendants: (theCase.defendants ?? []).map((defendant) => ({
      name: defendant.name,
      nationalId: defendant.nationalId,
      // Only the latest verdict is relevant
      verdict: defendant.verdicts?.[0],
    })),
  })
}

// The defendants for whom the court of appeals verdict counts, each with that
// verdict. A recorded verdict alone is not enough: the appeal has to be
// completed and the defendant still party to it, not withdrawn from it.
const getAppealVerdictDefendants = (
  theCase: Pick<Case, 'verdictAppealCase' | 'defendants'>,
) =>
  (theCase.defendants ?? []).flatMap((defendant) => {
    const appealVerdict = getLatestAppealVerdict(defendant.appealVerdicts)

    return appealVerdict &&
      isAppealVerdictInEffect(theCase.verdictAppealCase, defendant.id)
      ? [{ defendant, appealVerdict }]
      : []
  })

// The defendants sent to enforcement on the court of appeals verdict
const getSentAppealVerdictDefendants = (
  theCase: Pick<Case, 'verdictAppealCase' | 'defendants'>,
) =>
  getAppealVerdictDefendants(theCase).filter(
    ({ defendant }) => defendant.isSentToPrisonAdmin,
  )

/**
 * Whether the case went to the prison administration on the court of appeals
 * verdict rather than the district court verdict: a defendant for whom the
 * court of appeals verdict counts was sent to enforcement.
 */
export const isAppealVerdictSentToPrisonAdmin = (
  theCase: Pick<Case, 'verdictAppealCase' | 'defendants'>,
): boolean => getSentAppealVerdictDefendants(theCase).length > 0

/**
 * The reviewing prosecutor's signature on the court of appeals verdict of the
 * defendants sent to enforcement: when the public prosecution's decision on it
 * was recorded, and by whom. Both are empty when the verdict was sent without
 * a recorded decision: no one signed it, and the indictment's reviewer did not
 * review the court of appeals verdict.
 */
export const getAppealVerdictReview = (
  theCase: Pick<Case, 'verdictAppealCase' | 'defendants'>,
): { date?: Date; reviewerName?: string } => {
  const reviewEvent = DefendantEventLog.getEventLogByEventType(
    DefendantEventType.APPEAL_VERDICT_REVIEWED,
    getDefendantsEventLogs(
      getSentAppealVerdictDefendants(theCase).map(({ defendant }) => defendant),
    ),
  )

  return {
    date: reviewEvent?.created,
    reviewerName: reviewEvent?.userName,
  }
}

export const createAppealVerdictSentToPrisonAdminPdf = (
  theCase: Case,
): Promise<Buffer> => {
  const sentDefendants = getSentAppealVerdictDefendants(theCase)
  const review = getAppealVerdictReview(theCase)

  return createSentToPrisonAdminPdf({
    courtName: 'Landsréttur',
    rulingDate: theCase.verdictAppealCase?.appealRulingDate,
    caseNumber: theCase.verdictAppealCase?.appealCaseNumber,
    sentToPrisonAdminDate: DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.SENT_TO_PRISON_ADMIN,
      getDefendantsEventLogs(sentDefendants.map(({ defendant }) => defendant)),
    ),
    reviewDate: review.date,
    reviewerName: review.reviewerName,
    defendants: sentDefendants.map(({ defendant, appealVerdict }) => ({
      name: defendant.name,
      nationalId: defendant.nationalId,
      verdict: appealVerdict,
    })),
  })
}
