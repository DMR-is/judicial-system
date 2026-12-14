import { Response } from 'express'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import {
  AppealCaseState,
  AppealEventType,
  CaseIndictmentRulingDecision,
  CaseType,
  DefendantEventType,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from './createTestingCaseModule'

import {
  createAppealVerdictSentToPrisonAdminPdf,
  createFineSentToPrisonAdminPdf,
  createRulingSentToPrisonAdminPdf,
} from '../../../formatters'
import { Case } from '../../repository'

// Only the documents are mocked: which defendants each one covers is the
// real rule, the one the routes check before serving it
jest.mock(
  '../../../formatters/generatedPdfs/rulingSentToPrisonAdminPdf',
  () => ({
    ...jest.requireActual(
      '../../../formatters/generatedPdfs/rulingSentToPrisonAdminPdf',
    ),
    createRulingSentToPrisonAdminPdf: jest.fn(),
    createAppealVerdictSentToPrisonAdminPdf: jest.fn(),
  }),
)
jest.mock('../../../formatters/generatedPdfs/fineSentToPrisonAdminPdf')

type Route =
  | 'getRulingSentToPrisonAdminPdf'
  | 'getAppealVerdictSentToPrisonAdminPdf'

const caseId = uuid()
const appellantId = uuid()
const coDefendantId = uuid()
const pdf = Buffer.from(uuid())

const sentOn = (date: string) => [
  {
    eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
    created: new Date(date),
  },
]

// The appellant is sent on the court of appeals verdict after it was given,
// the co-defendant who did not appeal on the district court verdict
const caseWith = (sent: { appellant: boolean; coDefendant: boolean }): Case =>
  ({
    id: caseId,
    type: CaseType.INDICTMENT,
    indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
    verdictAppealCase: {
      appealState: AppealCaseState.COMPLETED,
      appealRulingDate: new Date('2026-10-02T00:00:00.000Z'),
      appealEventLogs: [
        {
          defendantId: appellantId,
          eventType: AppealEventType.APPEALED,
          created: new Date('2026-05-10T12:00:00.000Z'),
        },
      ],
    },
    defendants: [
      {
        id: appellantId,
        isSentToPrisonAdmin: sent.appellant,
        eventLogs: sent.appellant ? sentOn('2026-11-30T12:00:00.000Z') : [],
      },
      {
        id: coDefendantId,
        isSentToPrisonAdmin: sent.coDefendant,
        eventLogs: sent.coDefendant ? sentOn('2026-06-10T12:00:00.000Z') : [],
      },
    ],
  } as unknown as Case)

const fineCase = {
  id: caseId,
  type: CaseType.INDICTMENT,
  indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
  defendants: [{ id: coDefendantId, isSentToPrisonAdmin: true }],
} as unknown as Case

// The office and the prison administration reach the same documents through
// their own controllers, which share the logic
describe.each(['caseController', 'limitedAccessCaseController'] as const)(
  '%s - Get sent to prison admin pdfs',
  (controllerName) => {
    let res: Response
    let getPdf: (route: Route, theCase: Case) => Promise<void>

    beforeEach(async () => {
      const module = await createTestingCaseModule()
      const controller = module[controllerName]
      res = { end: jest.fn() } as unknown as Response
      getPdf = (route, theCase) => controller[route](caseId, theCase, res)

      for (const generator of [
        createRulingSentToPrisonAdminPdf,
        createAppealVerdictSentToPrisonAdminPdf,
        createFineSentToPrisonAdminPdf,
      ]) {
        ;(generator as jest.Mock).mockReset().mockResolvedValue(pdf)
      }
    })

    it.each([
      [
        'the district court document to co-defendants sent on different verdicts',
        'getRulingSentToPrisonAdminPdf',
        caseWith({ appellant: true, coDefendant: true }),
        createRulingSentToPrisonAdminPdf,
      ],
      [
        'the court of appeals document to co-defendants sent on different verdicts',
        'getAppealVerdictSentToPrisonAdminPdf',
        caseWith({ appellant: true, coDefendant: true }),
        createAppealVerdictSentToPrisonAdminPdf,
      ],
      [
        'the fine document on the ruling route for a fine',
        'getRulingSentToPrisonAdminPdf',
        fineCase,
        createFineSentToPrisonAdminPdf,
      ],
    ] as const)('serves %s', async (_, route, theCase, generator) => {
      await getPdf(route, theCase)

      expect(generator).toHaveBeenCalledWith(theCase)
      expect(res.end).toHaveBeenCalledWith(pdf)
    })

    it.each([
      [
        'the district court document when only the appellant was sent',
        'getRulingSentToPrisonAdminPdf',
        caseWith({ appellant: true, coDefendant: false }),
      ],
      [
        'the court of appeals document when only the co-defendant was sent',
        'getAppealVerdictSentToPrisonAdminPdf',
        caseWith({ appellant: false, coDefendant: true }),
      ],
    ] as const)('refuses %s', async (_, route, theCase) => {
      await expect(getPdf(route, theCase)).rejects.toThrow(BadRequestException)

      expect(createRulingSentToPrisonAdminPdf).not.toHaveBeenCalled()
      expect(createAppealVerdictSentToPrisonAdminPdf).not.toHaveBeenCalled()
      expect(res.end).not.toHaveBeenCalled()
    })
  },
)
