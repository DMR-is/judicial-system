import PDFDocument from 'pdfkit'

import {
  AppealCaseState,
  AppealEventType,
  AppealVerdictReviewDecision,
  DefendantEventType,
  ServiceRequirement,
  VerdictAppealDecision,
} from '@judicial/judicial-system/types'

import { Case } from '../../modules/repository'
import {
  createAppealVerdictSentToPrisonAdminPdf,
  createRulingSentToPrisonAdminPdf,
  getDefendantsSentOnVerdict,
} from './rulingSentToPrisonAdminPdf'

const appealedDate = new Date('2026-05-10T12:00:00.000Z')
const appealVerdictReviewedDate = new Date('2026-10-10T12:00:00.000Z')

// Co-defendants sent on different verdicts: Defendant Two did not appeal and
// was sent on the district court verdict on 10.06, Defendant One appealed and
// was sent on the court of appeals verdict on 30.11. Defendant Three was party
// to the appeal and has not been sent, so is on neither document.
const appealedCase = {
  courtCaseNumber: 'S-1/2026',
  rulingDate: new Date('2026-05-04T12:00:00.000Z'),
  court: { name: 'Héraðsdómur Reykjavíkur' },
  indictmentReviewer: { name: 'Case Reviewer' },
  verdictAppealCase: {
    appealCaseNumber: '123/2026',
    appealRulingDate: new Date('2026-10-02T12:00:00.000Z'),
    appealState: AppealCaseState.COMPLETED,
    appealEventLogs: [
      {
        defendantId: 'defendant-1',
        eventType: AppealEventType.APPEALED,
        created: appealedDate,
      },
      {
        defendantId: 'defendant-3',
        eventType: AppealEventType.APPEALED,
        created: appealedDate,
      },
    ],
  },
  defendants: [
    {
      id: 'defendant-1',
      name: 'Defendant One',
      nationalId: '0101303019',
      isSentToPrisonAdmin: true,
      appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
      verdicts: [
        {
          serviceRequirement: ServiceRequirement.NOT_APPLICABLE,
          appealDecision: VerdictAppealDecision.ACCEPT,
        },
      ],
      appealVerdicts: [
        {
          created: new Date('2026-10-02T12:00:00.000Z'),
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceDate: new Date('2026-10-15T12:00:00.000Z'),
          appealDecision: VerdictAppealDecision.POSTPONE,
        },
      ],
      eventLogs: [
        {
          eventType: DefendantEventType.INDICTMENT_REVIEWED,
          created: new Date('2026-06-05T12:00:00.000Z'),
          userName: 'Appellant Reviewer',
        },
        {
          eventType: DefendantEventType.APPEAL_VERDICT_REVIEWED,
          created: appealVerdictReviewedDate,
          userName: 'Appeal Verdict Reviewer',
        },
        {
          eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
          created: new Date('2026-11-30T12:00:00.000Z'),
        },
      ],
    },
    {
      id: 'defendant-2',
      name: 'Defendant Two',
      nationalId: '0202303019',
      isSentToPrisonAdmin: true,
      verdicts: [
        {
          serviceRequirement: ServiceRequirement.NOT_REQUIRED,
          appealDecision: VerdictAppealDecision.ACCEPT,
        },
      ],
      eventLogs: [
        {
          eventType: DefendantEventType.INDICTMENT_REVIEWED,
          created: new Date('2026-06-01T12:00:00.000Z'),
          userName: 'District Reviewer',
        },
        {
          eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
          created: new Date('2026-06-10T12:00:00.000Z'),
        },
      ],
    },
    {
      id: 'defendant-3',
      name: 'Defendant Three',
      nationalId: '0303303019',
      isSentToPrisonAdmin: false,
      appealVerdicts: [
        {
          created: new Date('2026-10-02T12:00:00.000Z'),
          serviceRequirement: ServiceRequirement.NOT_REQUIRED,
        },
      ],
      eventLogs: [
        {
          eventType: DefendantEventType.APPEAL_VERDICT_REVIEWED,
          created: new Date('2026-11-20T12:00:00.000Z'),
          userName: 'Other Reviewer',
        },
      ],
    },
  ],
} as unknown as Case

// A served court of appeals verdict sent to enforcement before the public
// prosecution recorded a decision on it
const sentWithoutDecisionCase = {
  ...appealedCase,
  defendants: [
    {
      ...appealedCase.defendants?.[0],
      appealVerdictReviewDecision: undefined,
      eventLogs: appealedCase.defendants?.[0].eventLogs?.filter(
        (eventLog) =>
          eventLog.eventType !== DefendantEventType.APPEAL_VERDICT_REVIEWED,
      ),
    },
    ...(appealedCase.defendants?.slice(1) ?? []),
  ],
} as Case

const namesSentOn = (
  theCase: Case,
  verdict: Parameters<typeof getDefendantsSentOnVerdict>[1],
) =>
  getDefendantsSentOnVerdict(theCase, verdict).map(
    (defendant) => defendant.name,
  )

const renderedText = async (render: () => Promise<Buffer>) => {
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text')

  const pdf = await render()

  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')

  return textSpy.mock.calls.map(([text]) => String(text)).join('|')
}

// Which defendant goes on which document is the shared getEnforcedVerdict
// rule, tested in the types lib, and the documents below show the split. What
// the backend adds is reading the send date off the event log.
describe('getDefendantsSentOnVerdict', () => {
  it('keeps an appellant sent before the court of appeals ruled on the district court verdict', () => {
    const sentEarlyCase = {
      ...appealedCase,
      defendants: [
        {
          ...appealedCase.defendants?.[0],
          eventLogs: [
            {
              eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
              created: new Date('2026-06-20T12:00:00.000Z'),
            },
          ],
        },
        ...(appealedCase.defendants?.slice(1) ?? []),
      ],
    } as Case

    expect(namesSentOn(sentEarlyCase, 'DISTRICT_COURT')).toEqual([
      'Defendant One',
      'Defendant Two',
    ])
    expect(namesSentOn(sentEarlyCase, 'COURT_OF_APPEALS')).toEqual([])
  })
})

describe('createAppealVerdictSentToPrisonAdminPdf', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('describes the court of appeals verdict and only the defendants sent on it', async () => {
    const text = await renderedText(() =>
      createAppealVerdictSentToPrisonAdminPdf(appealedCase),
    )

    expect(text).toContain('Landsréttur')
    expect(text).toContain('Dómsuppkvaðning 02.10.2026')
    expect(text).toContain('Mál nr. 123/2026')
    expect(text).toContain('Sent til fullnustu 30.11.2026')
    expect(text).toContain('10.10.2026')
    expect(text).toContain('Appeal Verdict Reviewer')
    expect(text).toContain('Defendant One')
    expect(text).toContain('15.10.2026')
    // The defendant's decision on the court of appeals verdict, not the
    // district one
    expect(text).toContain('Ákvörðun dómþola: |Tekur áfrýjunarfrest')
    expect(text).toContain('Ákvörðun saksóknara: |Unir dómi')
    expect(text).not.toContain('Héraðsdómur Reykjavíkur')
    expect(text).not.toContain('S-1/2026')
    expect(text).not.toContain('Defendant Two')
    expect(text).not.toContain('10.06.2026')
    expect(text).not.toContain('Defendant Three')
    expect(text).not.toContain('Other Reviewer')
  })

  it('leaves the sign-off blank when the verdict was sent without a recorded decision', async () => {
    const text = await renderedText(() =>
      createAppealVerdictSentToPrisonAdminPdf(sentWithoutDecisionCase),
    )

    expect(text).not.toContain('undefined')
    expect(text).not.toContain('Case Reviewer')
  })
})

describe('createRulingSentToPrisonAdminPdf', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('describes the district court verdict and only the defendants sent on it', async () => {
    const text = await renderedText(() =>
      createRulingSentToPrisonAdminPdf(appealedCase),
    )

    expect(text).toContain('Héraðsdómur Reykjavíkur')
    expect(text).toContain('Dómsuppkvaðning 04.05.2026')
    expect(text).toContain('Mál nr. S-1/2026')
    expect(text).toContain('Sent til fullnustu 10.06.2026')
    // The review of the defendants on this document, not the later review of
    // the co-defendant sent on the court of appeals verdict
    expect(text).toContain('01.06.2026')
    expect(text).not.toContain('05.06.2026')
    // Signed by whoever made that review, not by the case's reviewer
    expect(text).toContain('District Reviewer')
    expect(text).not.toContain('Appellant Reviewer')
    expect(text).not.toContain('Case Reviewer')
    expect(text).toContain('Defendant Two')
    expect(text).toContain('Birting dóms ekki þörf')
    expect(text).toContain('Ákvörðun dómþola: |Unir dómi')
    expect(text).not.toContain('Landsréttur')
    expect(text).not.toContain('Defendant One')
    expect(text).not.toContain('Dómfelldi var viðstaddur dómsuppkvaðningu')
    expect(text).not.toContain('30.11.2026')
    expect(text).not.toContain('Defendant Three')
  })

  it('names the case reviewer for a review recorded without a name', async () => {
    const text = await renderedText(() =>
      createRulingSentToPrisonAdminPdf({
        ...appealedCase,
        defendants: appealedCase.defendants?.map((defendant) => ({
          ...defendant,
          eventLogs: defendant.eventLogs?.map(
            ({ userName: _, ...eventLog }) => eventLog,
          ),
        })),
      } as Case),
    )

    expect(text).toContain('01.06.2026')
    expect(text).toContain('Case Reviewer')
    expect(text).not.toContain('District Reviewer')
  })
})
