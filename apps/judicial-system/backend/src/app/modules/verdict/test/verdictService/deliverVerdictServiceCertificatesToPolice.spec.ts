import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { DefendantEventType } from '@judicial/judicial-system/types'

import { createTestingVerdictModule } from '../createTestingVerdictModule'

import { InternalCaseService, PdfService } from '../../../case'
import { DefendantService } from '../../../defendant'
import { Case, Defendant, User, Verdict } from '../../../repository'
import { VerdictService } from '../../verdict.service'
import { modelInstance } from '../modelInstance'

describe('VerdictService - deliverVerdictServiceCertificatesToPolice', () => {
  const caseId = uuid()
  const defendantId = uuid()
  const olderVerdictId = uuid()
  const newerVerdictId = uuid()
  const transaction = {} as Transaction

  let verdictService: VerdictService
  let mockInternalCaseService: InternalCaseService
  let mockPdfService: PdfService
  let mockDefendantService: DefendantService

  beforeEach(async () => {
    jest.resetAllMocks()

    const {
      verdictService: service,
      internalCaseService,
      pdfService,
      defendantService,
      sequelize,
    } = await createTestingVerdictModule()

    const mockTransaction = (sequelize as Sequelize).transaction as jest.Mock
    mockTransaction.mockImplementation((fn) => fn(transaction))

    verdictService = service
    mockInternalCaseService = internalCaseService
    mockPdfService = pdfService
    mockDefendantService = defendantService
  })

  it('uses the newest verdict for the pdf and the delivery event, sending as the judge', async () => {
    const olderVerdict = {
      id: olderVerdictId,
      created: new Date('2026-01-01'),
    } as Verdict
    const newerVerdict = {
      id: newerVerdictId,
      created: new Date('2026-06-01'),
    } as Verdict

    const defendant = {
      id: defendantId,
      // Older first: must not use verdicts[0]
      verdicts: [olderVerdict, newerVerdict],
    } as Defendant

    const judge = modelInstance<User>({
      id: uuid(),
      name: 'District Judge',
      created: new Date(),
      modified: new Date(),
    })

    const theCase = {
      id: caseId,
      judge,
      defendants: [defendant],
    } as Case

    const mockGetDefendants =
      mockInternalCaseService.getIndictmentCaseDefendantsWithExpiredAppealDeadline as jest.Mock
    mockGetDefendants.mockResolvedValue([{ theCase, defendant }])

    const mockGetPdf =
      mockPdfService.getVerdictServiceCertificatePdf as jest.Mock
    mockGetPdf.mockResolvedValue(Buffer.from('pdf'))

    const mockDeliver =
      mockInternalCaseService.deliverCaseToPoliceWithFiles as jest.Mock
    mockDeliver.mockResolvedValue(true)

    const mockCreateEvent =
      mockDefendantService.createDefendantEvent as jest.Mock
    mockCreateEvent.mockResolvedValue(undefined)

    await verdictService.deliverVerdictServiceCertificatesToPolice()

    expect(mockGetPdf).toHaveBeenCalledWith(theCase, defendant, newerVerdict)
    expect(mockDeliver).toHaveBeenCalledWith(
      theCase,
      expect.objectContaining({ id: judge.id, name: 'District Judge' }),
      expect.anything(),
    )
    expect(mockCreateEvent).toHaveBeenCalledWith(
      {
        caseId,
        defendantId,
        eventType:
          DefendantEventType.VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE,
        verdictId: newerVerdictId,
      },
      transaction,
    )
  })
})
