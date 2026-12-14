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
  getAppealVerdictReview,
  isAppealVerdictSentToPrisonAdmin,
} from './rulingSentToPrisonAdminPdf'

const sentDate = new Date('2026-11-30T12:00:00.000Z')
const indictmentReviewedDate = new Date('2026-06-01T12:00:00.000Z')
const appealVerdictReviewedDate = new Date('2026-10-10T12:00:00.000Z')
const appealedDate = new Date('2026-05-10T12:00:00.000Z')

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
          created: indictmentReviewedDate,
          userName: 'District Reviewer',
        },
        {
          eventType: DefendantEventType.APPEAL_VERDICT_REVIEWED,
          created: appealVerdictReviewedDate,
          userName: 'Appeal Verdict Reviewer',
        },
        {
          eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
          created: sentDate,
        },
      ],
    },
    {
      // Not party to the appeal: no court of appeals verdict
      id: 'defendant-2',
      name: 'Defendant Two',
      nationalId: '0202303019',
      verdicts: [{ serviceRequirement: ServiceRequirement.NOT_REQUIRED }],
    },
    {
      // Party to the appeal but not sent to enforcement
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

const renderedText = async (render: () => Promise<Buffer>) => {
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text')

  const pdf = await render()

  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')

  return textSpy.mock.calls.map(([text]) => String(text)).join('|')
}

describe('isAppealVerdictSentToPrisonAdmin', () => {
  it('is true when a defendant on the appeal was sent to enforcement', () => {
    expect(isAppealVerdictSentToPrisonAdmin(appealedCase)).toBe(true)
  })

  it('is false when no defendant on the appeal was sent', () => {
    expect(
      isAppealVerdictSentToPrisonAdmin({
        ...appealedCase,
        defendants: appealedCase.defendants?.map((defendant) => ({
          ...defendant,
          isSentToPrisonAdmin: false,
        })),
      } as Case),
    ).toBe(false)
  })

  it('is false when the case has no verdict appeal', () => {
    expect(
      isAppealVerdictSentToPrisonAdmin({
        ...appealedCase,
        verdictAppealCase: undefined,
      } as Case),
    ).toBe(false)
  })

  it('is false when the verdict appeal is not completed', () => {
    expect(
      isAppealVerdictSentToPrisonAdmin({
        ...appealedCase,
        verdictAppealCase: {
          ...appealedCase.verdictAppealCase,
          appealState: AppealCaseState.RECEIVED,
        },
      } as Case),
    ).toBe(false)
  })

  it('is false when the sent defendant withdrew from the appeal', () => {
    expect(
      isAppealVerdictSentToPrisonAdmin({
        ...appealedCase,
        verdictAppealCase: {
          ...appealedCase.verdictAppealCase,
          appealEventLogs: [
            ...(appealedCase.verdictAppealCase?.appealEventLogs ?? []),
            {
              defendantId: 'defendant-1',
              eventType: AppealEventType.APPEAL_WITHDRAWN,
              created: new Date('2026-05-11T12:00:00.000Z'),
            },
          ],
        },
      } as Case),
    ).toBe(false)
  })

  it('is false when only a defendant who was not on the appeal was sent', () => {
    expect(
      isAppealVerdictSentToPrisonAdmin({
        ...appealedCase,
        defendants: [
          { ...appealedCase.defendants?.[0], isSentToPrisonAdmin: false },
          { ...appealedCase.defendants?.[1], isSentToPrisonAdmin: true },
          appealedCase.defendants?.[2],
        ],
      } as Case),
    ).toBe(false)
  })
})

describe('getAppealVerdictReview', () => {
  it('uses the date and name of the decision for the defendants sent', () => {
    expect(getAppealVerdictReview(appealedCase)).toEqual({
      date: appealVerdictReviewedDate,
      reviewerName: 'Appeal Verdict Reviewer',
    })
  })

  it('is empty when the verdict was sent without a recorded decision', () => {
    expect(getAppealVerdictReview(sentWithoutDecisionCase)).toEqual({
      date: undefined,
      reviewerName: undefined,
    })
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
    expect(text).not.toContain('Defendant Three')
    expect(text).not.toContain('Other Reviewer')
  })

  it('leaves the sign-off blank when the verdict was sent without a recorded decision', async () => {
    const text = await renderedText(() =>
      createAppealVerdictSentToPrisonAdminPdf(sentWithoutDecisionCase),
    )

    expect(text).toContain('Dagsetning áritunar: ')
    expect(text).toContain('Yfirlestur: ')
    expect(text).not.toContain('undefined')
    expect(text).not.toContain('Case Reviewer')
    expect(text).not.toContain('Other Reviewer')
  })
})

describe('createRulingSentToPrisonAdminPdf', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('still describes the district court verdict', async () => {
    const text = await renderedText(() =>
      createRulingSentToPrisonAdminPdf(appealedCase),
    )

    expect(text).toContain('Héraðsdómur Reykjavíkur')
    expect(text).toContain('Dómsuppkvaðning 04.05.2026')
    expect(text).toContain('Mál nr. S-1/2026')
    expect(text).toContain('01.06.2026')
    expect(text).toContain('Case Reviewer')
    expect(text).toContain('Dómfelldi var viðstaddur dómsuppkvaðningu')
    expect(text).toContain('Ákvörðun dómþola: |Unir dómi')
    expect(text).toContain('Defendant Two')
    expect(text).toContain('Birting dóms ekki þörf')
  })
})
