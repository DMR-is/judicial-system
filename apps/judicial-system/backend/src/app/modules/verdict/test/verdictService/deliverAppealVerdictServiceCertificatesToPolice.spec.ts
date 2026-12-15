import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { DefendantEventType } from '@judicial/judicial-system/types'

import { createTestingVerdictModule } from '../createTestingVerdictModule'

import { AppealVerdictService } from '../../../appeal-verdict/appealVerdict.service'
import { InternalCaseService, PdfService } from '../../../case'
import { DefendantService } from '../../../defendant'
import { PoliceDocumentType } from '../../../police'
import {
  AppealCase,
  AppealVerdict,
  Case,
  Defendant,
  User,
} from '../../../repository'
import { VerdictService } from '../../verdict.service'

describe('VerdictService - deliverAppealVerdictServiceCertificatesToPolice', () => {
  const transaction = {} as Transaction
  const caseId = uuid()
  const defendant = { id: uuid() } as Defendant
  const appealVerdict = { id: uuid() } as AppealVerdict

  const user = (name: string) =>
    ({
      id: uuid(),
      name,
      created: new Date(),
      modified: new Date(),
    } as User)
  const districtJudge = user('District Judge')
  const presidingJudge = user('Presiding Judge')
  const otherJudge = user('Other Judge')

  let verdictService: VerdictService
  let mockInternalCaseService: InternalCaseService
  let mockPdfService: PdfService
  let mockDefendantService: DefendantService
  let mockAppealVerdictService: AppealVerdictService

  beforeEach(async () => {
    jest.resetAllMocks()

    const {
      verdictService: service,
      internalCaseService,
      pdfService,
      defendantService,
      appealVerdictService,
      sequelize,
    } = await createTestingVerdictModule()

    const mockTransaction = (sequelize as Sequelize).transaction as jest.Mock
    mockTransaction.mockImplementation((fn) => fn(transaction))

    verdictService = service
    mockInternalCaseService = internalCaseService
    mockPdfService = pdfService
    mockDefendantService = defendantService
    mockAppealVerdictService = appealVerdictService
  })

  const deliver = async (verdictAppealCase?: AppealCase) => {
    const theCase = {
      id: caseId,
      judge: districtJudge,
      verdictAppealCase,
    } as Case

    ;(
      mockInternalCaseService.getIndictmentCaseDefendantsWithExpiredAppealVerdictAppealDeadline as jest.Mock
    ).mockResolvedValue([{ theCase, defendant, appealVerdict }])
    ;(
      mockAppealVerdictService.getDeliveredToDefenderName as jest.Mock
    ).mockResolvedValue('Defender Name')
    ;(
      mockPdfService.getAppealVerdictServiceCertificatePdf as jest.Mock
    ).mockResolvedValue(Buffer.from('pdf'))
    const mockDeliver =
      mockInternalCaseService.deliverCaseToPoliceWithFiles as jest.Mock
    mockDeliver.mockResolvedValue(true)

    const result =
      await verdictService.deliverAppealVerdictServiceCertificatesToPolice()

    return { theCase, mockDeliver, result }
  }

  it('sends the certificate naming the defender to LÖKE as the presiding judge and records it', async () => {
    const { theCase, mockDeliver, result } = await deliver({
      appealJudges: [
        { displayOrder: 1, user: otherJudge },
        { displayOrder: 0, user: presidingJudge },
      ],
    } as AppealCase)

    expect(
      mockPdfService.getAppealVerdictServiceCertificatePdf,
    ).toHaveBeenCalledWith(theCase, defendant, appealVerdict, 'Defender Name')
    expect(mockDeliver).toHaveBeenCalledWith(
      theCase,
      expect.objectContaining({ id: presidingJudge.id }),
      [
        {
          type: PoliceDocumentType.BRTNG_RVBD_LANDRETTAR,
          courtDocument: expect.any(String),
        },
      ],
    )
    expect(mockDefendantService.createDefendantEvent).toHaveBeenCalledWith(
      {
        caseId,
        defendantId: defendant.id,
        eventType:
          DefendantEventType.APPEAL_VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE,
      },
      transaction,
    )
    expect(result).toEqual([
      {
        caseId,
        defendantId: defendant.id,
        delivered: true,
        isAppealVerdict: true,
      },
    ])
  })

  it('sends as the district court judge when the bench is not known', async () => {
    const { mockDeliver } = await deliver({
      appealJudges: [],
    } as unknown as AppealCase)

    expect(mockDeliver).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: districtJudge.id }),
      expect.anything(),
    )
  })
})
