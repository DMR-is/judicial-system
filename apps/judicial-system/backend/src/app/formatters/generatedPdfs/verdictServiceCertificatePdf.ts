import PDFDocument from 'pdfkit'

import {
  formatDate,
  formatDOB,
  getVerdictAppealDecision,
} from '@judicial/judicial-system/formatters'
import { hasTimestamp } from '@judicial/judicial-system/types'
import {
  PUBLIC_PROSECUTORS_OFFICE_NAME,
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { serviceCertificate as strings } from '../../messages'
import {
  AppealSummonsServiceRecipient,
  AppealVerdict,
  Case,
  CivilClaimant,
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

type PartyFields = Pick<Defendant, 'name' | 'nationalId' | 'noNationalId'>

const formatAddress = (address?: string) => address ?? 'Ekki skráð'

const formatServedOnDefender = (defenderName?: string) =>
  `Birt fyrir verjanda ${defenderName ? `- ${defenderName}` : ''}`

const createServiceCertificate = ({
  heading,
  courtName,
  service,
  servedOnDefenderNote,
  partyLabel,
  party,
  address,
  prosecutorName,
  judgesLine,
  closingSentence,
  decision,
}: {
  heading: string
  courtName?: string
  service: ServiceFields
  servedOnDefenderNote: string
  partyLabel: string
  party: PartyFields
  address?: string
  prosecutorName?: string
  judgesLine?: { label: string; value: string }
  closingSentence?: string
  decision?: { appealDecision?: VerdictAppealDecision; appealDate?: Date }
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
  addMediumCenteredText(doc, heading, 'Times-Bold')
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
        ? servedOnDefenderNote
        : service.comment || 'Ekki skráð',
      'Times-Roman',
    )
  }

  addEmptyLines(doc, 3)

  addNormalText(doc, partyLabel, 'Times-Bold', true)
  addNormalText(
    doc,
    party.name && party.nationalId
      ? `${party.name}, ${formatDOB(party.nationalId, party.noNationalId)}`
      : 'Ekki skráður',
    'Times-Roman',
  )

  if (address !== undefined) {
    doc.text(` ${address}`, 50 + doc.widthOfString(partyLabel), doc.y + 5)
    doc.text('', 50)
  }

  addEmptyLines(doc, 3)

  addNormalText(doc, 'Ákærandi: ', 'Times-Bold', true)
  addNormalText(doc, prosecutorName || 'Ekki skráður', 'Times-Roman')

  if (judgesLine) {
    addEmptyLines(doc)

    addNormalText(doc, `${judgesLine.label}: `, 'Times-Bold', true)
    addNormalText(doc, judgesLine.value, 'Times-Roman')
  }

  if (closingSentence) {
    addEmptyLines(doc, 3)

    addNormalText(doc, closingSentence, 'Times-Bold', true)
  }

  if (decision) {
    addEmptyLines(doc)
    addEmptyLines(doc)

    addNormalText(doc, 'Ákvörðun dómþola: ', 'Times-Bold', true)
    addNormalText(
      doc,
      `${getVerdictAppealDecision(decision.appealDecision)} ${
        decision.appealDate ? formatDate(decision.appealDate, 'PPPp') : ''
      }`,
      'Times-Roman',
    )
  }

  doc.end()

  return new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(sinc))),
  )
}

const formatVerdictHeading = (caseNumber?: string) =>
  `Dómur í máli nr. ${caseNumber || ''}`

const VERDICT_PARTY_LABEL = 'Dómþoli: '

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
    heading: formatVerdictHeading(theCase.courtCaseNumber),
    courtName: theCase.court?.name,
    service: verdict,
    servedOnDefenderNote: formatServedOnDefender(deliveredToDefenderName),
    partyLabel: VERDICT_PARTY_LABEL,
    party: defendant,
    address: formatAddress(defendant.address),
    prosecutorName: theCase.prosecutor?.institution?.name,
    judgesLine: {
      label: getRole(theCase.judge?.role),
      value: theCase.judge ? theCase.judge.name : 'Ekki skráður',
    },
    closingSentence: verdict.isDefaultJudgement
      ? 'Dómur ásamt leiðbeiningum um rétt til endurupptöku málsins hefur verið birt fyrir dómfellda.'
      : APPEAL_INSTRUCTIONS_SENTENCE,
    decision: verdict,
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
    heading: formatVerdictHeading(
      theCase.verdictAppealCase?.appealCaseNumber ?? theCase.courtCaseNumber,
    ),
    courtName: COURT_OF_APPEALS_NAME,
    service: appealVerdict,
    servedOnDefenderNote: formatServedOnDefender(deliveredToDefenderName),
    partyLabel: VERDICT_PARTY_LABEL,
    party: defendant,
    address: formatAddress(defendant.address),
    prosecutorName: PUBLIC_PROSECUTORS_OFFICE_NAME,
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
    decision: appealVerdict,
  })

export type AppealSummonsRecipientParty =
  | { defendant: Defendant }
  | { civilClaimant: CivilClaimant }

// The police do not say which lawyer was served, so none is named
const getAppealSummonsRecipientFields = (
  recipient: AppealSummonsRecipientParty,
) =>
  'defendant' in recipient
    ? {
        partyLabel: 'Ákærði: ',
        party: recipient.defendant,
        address: formatAddress(recipient.defendant.address),
        servedOnDefenderNote: 'Birt fyrir verjanda',
      }
    : {
        partyLabel: 'Kröfuhafi: ',
        party: recipient.civilClaimant,
        servedOnDefenderNote: 'Birt fyrir lögmanni',
      }

export const createAppealSummonsServiceCertificate = ({
  theCase,
  recipient,
  service,
}: {
  theCase: Case
  recipient: AppealSummonsRecipientParty
  service: AppealSummonsServiceRecipient
}): Promise<Buffer> =>
  createServiceCertificate({
    // The district court's number and name, so that the certificate stays the
    // same when the court of appeals registers its own number
    heading: `Áfrýjunarstefna í máli nr. ${theCase.courtCaseNumber || ''}`,
    courtName: theCase.court?.name,
    service,
    ...getAppealSummonsRecipientFields(recipient),
    prosecutorName: PUBLIC_PROSECUTORS_OFFICE_NAME,
  })
