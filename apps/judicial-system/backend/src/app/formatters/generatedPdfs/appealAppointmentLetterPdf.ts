import PDFDocument from 'pdfkit'

import { formatDate } from '@judicial/judicial-system/formatters'

import {
  addEmptyLines,
  addNormalPlusCenteredText,
  addNormalPlusJustifiedText,
  addNormalPlusRightAlignedText,
  addNormalPlusText,
  basePlusFontSize,
  drawCourtConfirmation,
  setTitle,
  smallFontSize,
} from '../pdfHelpers'

/**
 * Which kind of advocate the letter appoints, which is most of what differs.
 */
export enum AppealAppointmentKind {
  DEFENDER = 'DEFENDER',
  SPOKESPERSON = 'SPOKESPERSON',
}

export interface AppealAppointmentLetter {
  kind: AppealAppointmentKind
  /**
   * The advocate being appointed, who is also who the letter is addressed to.
   */
  advocateName: string
  /** Their firm, as the lawyer register records it. */
  advocatePractice?: string | null
  /**
   * Style-of-cause for the appeal ("Ákæruvaldið gegn …" or a free-form edit).
   */
  caseName: string
  /**
   * The names of the accused on the case, as the case records them. The title
   * puts each accused on a line of its own, finding them in the case name by
   * its separators; a name that itself contains one - a company such as
   * "Jón og synir ehf." - makes that impossible, and these are what tell.
   */
  defendantNames: string[]
  /**
   * The district court and its case number, which a completed case always has.
   */
  courtName: string
  courtCaseNumber: string
  /** The court of appeals number, which nothing records yet. */
  appealCaseNumber?: string | null
  /** When the áfrýjunarstefna was issued, if one has been. */
  appealSummonsDate?: Date | string | null
  /**
   * Who appointed the advocate, at which court, and when - read off the
   * appointment event. The confirmation stamp names all three.
   */
  appointedBy: { name: string; title?: string | null; institution: string }
  appointedDate: Date | string
  /**
   * Everyone who gets a copy, one per line in the order the letter lists them.
   */
  copyTo: string[]
}

// What stands in for the court of appeals case number, which is recorded on a
// step that does not exist yet.
const NO_APPEAL_CASE_NUMBER = 'xxx/xxxx'

/**
 * What the copy line says in place of a party the case does not name. A party
 * with nobody recorded is still a party, and saying so reads as a gap to be
 * filled - where leaving the line out reads as a list that is complete.
 */
export const NOT_RECORDED = 'Ekki skráð'

// The court's own stationery, reproduced from the court's own letters. Fixed
// text rather than institution data: this letter only ever comes from the court
// of appeals, and the address it carries is the court's, not anything the case
// knows.
const FOOTER = [
  'Vesturvör 2  |  200 Kópavogur  |  Sími: 432-5300',
  'Kt. 470717-1060  |  landsrettur@landsrettur.is  |  landsrettur.is',
]

// Measured off those letters, in points. The footer and its rule sit outside
// the text column, against the page's own right margin. The head of the first
// page carries the confirmation stamp, which ends well above the text column.
const PAGE_MARGIN = 36
const TEXT_LEFT = 71
const TEXT_RIGHT = 73
const TEXT_TOP = 96
const RULE_LENGTH = 261
const FOOTER_RULE_Y = 777
const FOOTER_TEXT_Y = 786
const FOOTER_LINE_HEIGHT = 12
const COPY_BLOCK_Y = 712
const COPY_LINE_HEIGHT = 17
const COPY_BLOCK_GAP = 24
const COPY_BLOCK_BOTTOM_GAP = 14

/**
 * Splits the accused named after " gegn " into one name each: on ", ", and
 * the last of those on its last " og ".
 */
const splitDefendantNames = (names: string): string[] => {
  const parts = names.split(', ')
  const last = parts.pop() ?? ''
  const index = last.lastIndexOf(' og ')

  return index === -1
    ? [...parts, last]
    : [...parts, last.slice(0, index), last.slice(index + ' og '.length)]
}

// What separates the accused in a case name, and so what no name may contain
// for the case name to be split on it.
const NAME_SEPARATORS = [', ', ' og ']

/**
 * The same title as the letter heads itself with: the prosecution, "gegn" and
 * the accused, each on a line of its own, when the stored name contains
 * " gegn ", otherwise a single line for free-form edits.
 *
 * Several accused are set one per line, as court documents head a case: a
 * comma after each name but the last two, which are joined by "og" at the end
 * of the line before the last. The case name need not list every accused on
 * the case - often only those who appealed - so any number of names found
 * there is split.
 *
 * The exception is a case where one of the accused has ", " or " og " in their
 * own name. Then a separator cannot be told from part of a name, and the
 * accused stay on one line. Declension leaves both in place, so the names as
 * the case records them answer that for the declined names in the title too.
 */
export const getAppealAppointmentCaseTitleLines = (
  caseName: string,
  defendantNames: string[],
) => {
  const separator = ' gegn '
  const index = caseName.indexOf(separator)

  if (index === -1) {
    return [caseName]
  }

  const accused = caseName.slice(index + separator.length)
  const names = splitDefendantNames(accused)
  const separatorInAName = defendantNames.some((name) =>
    NAME_SEPARATORS.some((nameSeparator) => name.includes(nameSeparator)),
  )

  const accusedLines =
    names.length > 1 && !separatorInAName
      ? names.map((name, nameIndex) =>
          nameIndex === names.length - 2
            ? `${name} og`
            : nameIndex < names.length - 2
            ? `${name},`
            : name,
        )
      : [accused]

  return [caseName.slice(0, index), 'gegn', ...accusedLines]
}

/**
 * The court of appeals number, or what stands in for it until one is recorded.
 */
export const getAppealCaseNumberOrPlaceholder = (
  appealCaseNumber?: string | null,
) => appealCaseNumber || NO_APPEAL_CASE_NUMBER

/**
 * The district court as the letter names it: "dómur Héraðsdóms Reykjavíkur",
 * not "dómur Héraðsdómur Reykjavíkur". Icelandic has no general way to decline
 * a name, but every district court is "Héraðsdómur <place>" and only the first
 * word changes - the same substitution the custody notice has made for years.
 */
export const getCourtNameInGenitive = (courtName?: string | null) =>
  courtName?.replace('dómur', 'dóms') ?? ''

/**
 * Who the letter is addressed to. Every advocate the court appoints is a
 * lawyer, whichever role it appoints them to, and that is how both letters
 * address them, with their firm beneath.
 *
 * The street address that follows on those letters is left out - the lawyer
 * register does not hold one - and so is the firm when the register has not
 * recorded it, rather than leaving a blank line in the block.
 */
export const getAppealAppointmentAddresseeLines = (
  advocateName: string,
  advocatePractice?: string | null,
): string[] =>
  [`${advocateName} lögmaður`, advocatePractice].filter(
    (line): line is string => Boolean(line),
  )

export const getAppealAppointmentSubject = (
  kind: AppealAppointmentKind,
  appealCaseNumber?: string | null,
) =>
  `Skipun ${
    kind === AppealAppointmentKind.DEFENDER ? 'verjanda' : 'réttargæslumanns'
  } í landsréttarmálinu nr. ${getAppealCaseNumberOrPlaceholder(
    appealCaseNumber,
  )}:`

/**
 * The paragraph that does the appointing, which is the point of the letter.
 * One paragraph rather than two lines: the notice about the deadline runs on
 * from the appointment in both letters.
 *
 * The court speaks in its own name and addresses the advocate as "þig", which
 * is gender-neutral, rather than in the formal plural, which has no neutral
 * form.
 *
 * It names nobody: the title above it already names the accused, and the
 * injured party is not named on these letters.
 */
export const getAppealAppointmentSentence = (kind: AppealAppointmentKind) =>
  `Landsréttur skipar þig hér með ${
    kind === AppealAppointmentKind.DEFENDER
      ? 'verjanda ákærða'
      : 'réttargæslumann brotaþola'
  }. Tilkynnt verður síðar um frest til greinargerðar í málinu.`

/**
 * What reached this court, and how. It carries both values the portal cannot
 * know yet, so it is where the placeholders show.
 */
export const getAppealAppointmentBody = (
  letter: Pick<
    AppealAppointmentLetter,
    | 'courtName'
    | 'courtCaseNumber'
    | 'caseName'
    | 'appealCaseNumber'
    | 'appealSummonsDate'
  >,
) =>
  `Landsrétti hefur borist dómur ${letter.courtName} í máli nr. ${
    letter.courtCaseNumber
  }; ${letter.caseName} sem áfrýjað var með áfrýjunarstefnu útgefinni ${
    letter.appealSummonsDate
      ? formatDate(letter.appealSummonsDate, 'PPP')
      : NOT_RECORDED
  }. Málsnúmer fyrir Landsrétti er ${getAppealCaseNumberOrPlaceholder(
    letter.appealCaseNumber,
  )}.`

const drawRule = (doc: PDFKit.PDFDocument, x: number, y: number) =>
  doc
    .moveTo(x, y)
    .lineTo(x + RULE_LENGTH, y)
    .lineWidth(1)
    .strokeColor('black')
    .stroke()

/**
 * Draws at an exact spot on the page rather than in the flow.
 *
 * The margins have to come off first: pdfkit treats text that starts below the
 * bottom margin as overflow and silently moves it - and everything after it -
 * onto a new page, which is how the stationery at the foot of this letter
 * turned a one-page letter into three.
 */
const drawAbsolute = (doc: PDFKit.PDFDocument, draw: () => void) => {
  const margins = doc.page.margins

  doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 }

  draw()

  doc.page.margins = margins
}

/** The court's address and its rule at the foot of each page. */
const drawStationery = (doc: PDFKit.PDFDocument) => {
  const pages = doc.bufferedPageRange()

  for (let page = 0; page < pages.count; page++) {
    doc.switchToPage(page)

    drawAbsolute(doc, () => {
      const footerRight = doc.page.width - PAGE_MARGIN

      drawRule(doc, footerRight - RULE_LENGTH, FOOTER_RULE_Y)

      doc.font('Times-Roman').fontSize(smallFontSize).fillColor('black')

      FOOTER.forEach((line, index) =>
        doc.text(
          line,
          PAGE_MARGIN,
          FOOTER_TEXT_Y + index * FOOTER_LINE_HEIGHT,
          { width: footerRight - PAGE_MARGIN, align: 'right' },
        ),
      )
    })
  }
}

/**
 * The copy line, anchored to the foot of the page as the letters have it -
 * unless the body has already run that far, in which case it follows the
 * signature instead of being overprinted by it, and when that would carry it
 * into the stationery, it starts the next page.
 */
const drawCopyRecipients = (doc: PDFKit.PDFDocument, copyTo: string[]) => {
  const lines = ['Afrit:', ...copyTo]
  const height = lines.length * COPY_LINE_HEIGHT
  const bottom = FOOTER_RULE_Y - COPY_BLOCK_BOTTOM_GAP

  // Where the letters put it, unless the list is long enough to reach the
  // stationery - a case with several accused names a party per line - in which
  // case it starts higher so it still ends above the rule. A body that has
  // already run that far pushes it down regardless.
  let top = Math.max(
    doc.y + COPY_BLOCK_GAP,
    Math.min(COPY_BLOCK_Y, bottom - height),
  )

  // The title also sets a line per accused, so with enough of them the body
  // and the list together no longer fit above the footer. Drawn at an exact
  // spot, the list would overprint it rather than flow on; it moves to the
  // head of a page of its own instead.
  if (top + height > bottom) {
    doc.addPage()
    top = TEXT_TOP
  }

  drawAbsolute(doc, () => {
    doc.font('Times-Roman').fontSize(basePlusFontSize).fillColor('black')

    lines.forEach((line, index) =>
      doc.text(line, TEXT_LEFT, top + index * COPY_LINE_HEIGHT),
    )
  })
}

/**
 * The letter by which the Court of Appeals appoints one party's advocate for
 * an appeal.
 *
 * Two letters in one formatter, because they differ in three places only: the
 * subject line, the sentence that appoints, and who is copied. A spokesperson's
 * letter also copies the appointed defenders; a defender's copies the
 * prosecution alone.
 *
 * Laid out from the court's own letters, down to where the rule
 * sits and how far the text column is inset. Where those letters carry the
 * court's wordmark, this one carries the confirmation stamp that every document
 * the court issues through the system carries: the letter exists only once the
 * court has confirmed the advocate, and the stamp names who did and when.
 *
 * The copy list and the footer are anchored to the foot of the page as they
 * are there, but the copy list gives way if a long letter would otherwise run
 * into it.
 *
 * Deliberately given everything it prints. The signatory and the date come from
 * the appointment event rather than the party row, which keeps neither, and
 * resolving that is the caller's job - this stays a pure function of its
 * arguments so it can be read against the letter it has to reproduce.
 */
export const createAppealAppointmentLetter = (
  letter: AppealAppointmentLetter,
): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: TEXT_TOP,
      bottom: PAGE_MARGIN * 2,
      left: TEXT_LEFT,
      right: TEXT_RIGHT,
    },
    bufferPages: true,
  })

  const chunks: Uint8Array[] = []

  doc.on('data', (chunk) => chunks.push(chunk))

  const title = getAppealAppointmentSubject(
    letter.kind,
    letter.appealCaseNumber,
  )

  setTitle(doc, title)

  drawCourtConfirmation(doc, {
    actor: letter.appointedBy.name,
    title: letter.appointedBy.title ?? undefined,
    institution: letter.appointedBy.institution,
    date: new Date(letter.appointedDate),
  })

  // The stamp leaves the cursor inside it, above the text column.
  doc.x = TEXT_LEFT
  doc.y = TEXT_TOP

  for (const line of getAppealAppointmentAddresseeLines(
    letter.advocateName,
    letter.advocatePractice,
  )) {
    addNormalPlusText(doc, line, 'Times-Roman')
  }

  addEmptyLines(doc, 3)

  // Where the letter was written and when, as formal letters carry it. The
  // court sits in Kópavogur.
  addNormalPlusRightAlignedText(
    doc,
    `Kópavogi, ${formatDate(letter.appointedDate, 'PPP')}`,
    'Times-Roman',
  )

  addEmptyLines(doc, 2)

  addNormalPlusText(doc, title, 'Times-Bold')

  addEmptyLines(doc)

  for (const line of getAppealAppointmentCaseTitleLines(
    letter.caseName,
    letter.defendantNames,
  )) {
    addNormalPlusText(doc, line, 'Times-Bold')
  }

  addEmptyLines(doc, 2)

  addNormalPlusJustifiedText(
    doc,
    getAppealAppointmentBody(letter),
    'Times-Roman',
  )

  addEmptyLines(doc)

  addNormalPlusJustifiedText(
    doc,
    getAppealAppointmentSentence(letter.kind),
    'Times-Roman',
  )

  addEmptyLines(doc, 4)

  addNormalPlusCenteredText(doc, 'Fyrir hönd Landsréttar', 'Times-Roman')

  addEmptyLines(doc, 2)

  addNormalPlusCenteredText(doc, letter.appointedBy.name, 'Times-Roman')

  if (letter.appointedBy.title) {
    addNormalPlusCenteredText(doc, letter.appointedBy.title, 'Times-Roman')
  }

  if (letter.copyTo.length > 0) {
    drawCopyRecipients(doc, letter.copyTo)
  }

  // Last, so it lands on every page the letter turned out to need.
  drawStationery(doc)

  doc.end()

  return new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(chunks))),
  )
}
