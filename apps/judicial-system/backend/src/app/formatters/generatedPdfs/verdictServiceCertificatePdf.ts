import PDFDocument from 'pdfkit'

import {
  formatDate,
  formatDOB,
  getVerdictAppealDecision,
} from '@judicial/judicial-system/formatters'
import { hasTimestamp } from '@judicial/judicial-system/types'
import {
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { serviceCertificate as strings } from '../../messages'
import {
  AppealVerdict,
  Case,
  Defendant,
  Verdict,
} from '../../modules/repository'
import {
  addEmptyLines,
  addLargeHeading,
  addMediumCenteredText,
  addNormalCenteredText,
  addNormalText,
  setTitle,
} from '../pdfHelpers'

const getRole = (userRole?: UserRole) => {
  switch (userRole) {
    case UserRole.DISTRICT_COURT_ASSISTANT: {
      return 'Aðstoðarmaður dómara'
    }
    default: {
      return 'Dómari'
    }
  }
}

// The court of appeals verdict is appealed on behalf of the public
// prosecution office, which therefore prosecutes the case at that stage
const COURT_OF_APPEALS_PROSECUTOR = 'Ríkissaksóknari'

const COURT_OF_APPEALS_NAME = 'Landsréttur'

/**
 * Lists the judges on a court of appeals bench, in bench order, the way the
 * certificate prints them: "x", "x og y" or "x, y og z".
 */
export const getAppealJudgesLine = (
  judgeNames: string[],
): { label: string; value: string } => {
  if (judgeNames.length === 0) {
    return { label: 'Dómari', value: 'Ekki skráður' }
  }

  if (judgeNames.length === 1) {
    return { label: 'Dómari', value: judgeNames[0] }
  }

  const allButLast = judgeNames.slice(0, -1).join(', ')
  const last = judgeNames[judgeNames.length - 1]

  return { label: 'Dómarar', value: `${allButLast} og ${last}` }
}

type ServiceFields = Pick<
  Verdict,
  'serviceDate' | 'serviceStatus' | 'servedBy' | 'comment'
>

const createServiceCertificate = ({
  caseNumber,
  courtName,
  service,
  deliveredToDefenderName,
  defendant,
  prosecutorName,
  judgesLine,
  closingSentence,
  appealDecision,
  appealDate,
}: {
  caseNumber?: string
  courtName?: string
  service: ServiceFields
  deliveredToDefenderName?: string
  defendant: Defendant
  prosecutorName?: string
  judgesLine: { label: string; value: string }
  closingSentence: string
  appealDecision?: VerdictAppealDecision
  appealDate?: Date
}): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: 80,
      bottom: 60,
      left: 50,
      right: 50,
    },
    bufferPages: true,
  })

  const sinc: Uint8Array[] = []

  doc.on('data', (chunk) => sinc.push(chunk))

  setTitle(doc, strings.title)

  addLargeHeading(doc, strings.title.toUpperCase(), 'Times-Bold')
  addMediumCenteredText(
    doc,
    `Dómur í máli nr. ${caseNumber || ''}`,
    'Times-Bold',
  )
  addNormalCenteredText(doc, courtName || '', 'Times-Bold')

  addEmptyLines(doc, 3)

  if (service.serviceDate) {
    const format = hasTimestamp(service.serviceDate) ? 'PPPp' : 'PPP'
    addMediumCenteredText(
      doc,
      `Birting tókst ${formatDate(service.serviceDate, format)}`,
      'Times-Bold',
    )
  }

  addEmptyLines(doc, 2)

  addNormalText(
    doc,
    `${
      service.serviceStatus === VerdictServiceStatus.LEGAL_PAPER ||
      service.serviceStatus === VerdictServiceStatus.ELECTRONICALLY
        ? 'Birtingarleið'
        : 'Birtingaraðili'
    }: `,
    'Times-Bold',
    true,
  )
  addNormalText(
    doc,
    service.serviceStatus === VerdictServiceStatus.ELECTRONICALLY
      ? 'Rafrænt pósthólf island.is'
      : service.serviceStatus === VerdictServiceStatus.LEGAL_PAPER
      ? 'Lögbirtingur'
      : service.servedBy || 'Ekki skráð',
    'Times-Roman',
  )

  addEmptyLines(doc)

  if (service.serviceStatus !== VerdictServiceStatus.ELECTRONICALLY) {
    addNormalText(doc, 'Athugasemd: ', 'Times-Bold', true)
    addNormalText(
      doc,
      service.serviceStatus === VerdictServiceStatus.DEFENDER
        ? `Birt fyrir verjanda ${
            deliveredToDefenderName ? `- ${deliveredToDefenderName}` : ''
          }`
        : service.comment || 'Ekki skráð',
      'Times-Roman',
    )
  }

  addEmptyLines(doc, 3)

  const defendantLabel = 'Dómþoli: '

  addNormalText(doc, defendantLabel, 'Times-Bold', true)
  addNormalText(
    doc,
    defendant.name && defendant.nationalId
      ? `${defendant.name}, ${formatDOB(
          defendant.nationalId,
          defendant.noNationalId,
        )}`
      : 'Ekki skráður',
    'Times-Roman',
  )

  doc.text(
    ` ${defendant.address ?? 'Ekki skráð'}`,
    50 + doc.widthOfString(defendantLabel),
    doc.y + 5,
  )
  doc.text('', 50)

  addEmptyLines(doc, 3)

  addNormalText(doc, 'Ákærandi: ', 'Times-Bold', true)
  addNormalText(doc, prosecutorName || 'Ekki skráður', 'Times-Roman')

  addEmptyLines(doc)

  addNormalText(doc, `${judgesLine.label}: `, 'Times-Bold', true)
  addNormalText(doc, judgesLine.value, 'Times-Roman')

  addEmptyLines(doc, 3)

  addNormalText(doc, closingSentence, 'Times-Bold', true)

  addEmptyLines(doc)
  addEmptyLines(doc)

  addNormalText(doc, 'Ákvörðun dómþola: ', 'Times-Bold', true)
  addNormalText(
    doc,
    `${getVerdictAppealDecision(appealDecision)} ${
      appealDate ? formatDate(appealDate, 'PPPp') : ''
    }`,
    'Times-Roman',
  )

  doc.end()

  return new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(sinc))),
  )
}

const APPEAL_INSTRUCTIONS_SENTENCE =
  'Dómur ásamt leiðbeiningum um áfrýjun og áfrýjunarfrest hefur verið birt fyrir dómfellda.'

export const createVerdictServiceCertificate = ({
  theCase,
  defendant,
  verdict,
  deliveredToDefenderName,
}: {
  theCase: Case
  defendant: Defendant
  verdict: Verdict
  deliveredToDefenderName?: string
}): Promise<Buffer> =>
  createServiceCertificate({
    caseNumber: theCase.courtCaseNumber,
    courtName: theCase.court?.name,
    service: verdict,
    deliveredToDefenderName,
    defendant,
    prosecutorName: theCase.prosecutor?.institution?.name,
    judgesLine: {
      label: getRole(theCase.judge?.role),
      value: theCase.judge ? theCase.judge.name : 'Ekki skráður',
    },
    closingSentence: verdict.isDefaultJudgement
      ? 'Dómur ásamt leiðbeiningum um rétt til endurupptöku málsins hefur verið birt fyrir dómfellda.'
      : APPEAL_INSTRUCTIONS_SENTENCE,
    appealDecision: verdict.appealDecision,
    appealDate: verdict.appealDate,
  })

export const createAppealVerdictServiceCertificate = ({
  theCase,
  defendant,
  appealVerdict,
  deliveredToDefenderName,
}: {
  theCase: Case
  defendant: Defendant
  appealVerdict: AppealVerdict
  deliveredToDefenderName?: string
}): Promise<Buffer> =>
  createServiceCertificate({
    // Same fallback as the court of appeals verdict sent to the police
    caseNumber:
      theCase.verdictAppealCase?.appealCaseNumber ?? theCase.courtCaseNumber,
    courtName: COURT_OF_APPEALS_NAME,
    service: appealVerdict,
    deliveredToDefenderName,
    defendant,
    prosecutorName: COURT_OF_APPEALS_PROSECUTOR,
    judgesLine: getAppealJudgesLine(
      (theCase.verdictAppealCase?.appealJudges ?? [])
        .slice()
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((judge) => judge.user?.name)
        .filter((name): name is string => Boolean(name)),
    ),
    // The district wording does not name a court, so it reads correctly for
    // the court of appeals verdict as well
    closingSentence: APPEAL_INSTRUCTIONS_SENTENCE,
    appealDecision: appealVerdict.appealDecision,
    appealDate: appealVerdict.appealDate,
  })
