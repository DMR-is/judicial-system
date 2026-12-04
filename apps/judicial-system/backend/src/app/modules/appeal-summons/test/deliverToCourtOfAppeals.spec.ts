import { v4 as uuid } from 'uuid'

import {
  AppealCaseType,
  CaseType,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealSummonsModule } from './createTestingAppealSummonsModule'

import { AwsS3Service } from '../../aws-s3'
import { PdfService } from '../../case'
import { CourtService } from '../../court'
import { AppealCase, AppealSummons, Case } from '../../repository'
import { AppealSummonsService } from '../appealSummons.service'

describe('AppealSummonsService - Deliver to court of appeals', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const summonsId = uuid()
  const user = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    courtCaseNumber: 'S-1/2026',
  } as Case

  const appealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber: '100/2026',
  } as AppealCase

  const sentToCourtOfAppealsDate = new Date()

  const summons = {
    id: summonsId,
    caseId,
    appealCaseId,
    hash: 'frozen-hash',
    sentToCourtOfAppealsDate,
  } as AppealSummons

  const key = `${caseId}/appealSummons/${summonsId}.pdf`
  // The slash of the court case number cannot be part of a file name.
  const name = 'Áfrýjunarstefna í máli S-1_2026.pdf'
  const url = 'https://s3.dummy.dd/appeal-summons'

  let appealSummonsService: AppealSummonsService
  let mockAwsS3Service: AwsS3Service
  let mockPdfService: PdfService
  let mockCourtService: CourtService

  beforeEach(async () => {
    const module = await createTestingAppealSummonsModule()

    appealSummonsService = module.appealSummonsService
    mockAwsS3Service = module.awsS3Service
    mockPdfService = module.pdfService
    mockCourtService = module.courtService

    // The automocks live on shared prototypes, so calls from one test would
    // otherwise be counted in the next.
    jest.clearAllMocks()
    ;(mockAwsS3Service.objectExists as jest.Mock).mockResolvedValue(true)
    ;(mockAwsS3Service.getSignedUrl as jest.Mock).mockResolvedValue(url)
    ;(mockCourtService.updateAppealCaseWithFile as jest.Mock).mockResolvedValue(
      {},
    )
  })

  const deliver = (
    deliveredSummons: AppealSummons = summons,
    deliveredAppealCase: AppealCase = appealCase,
  ) =>
    appealSummonsService.deliverAppealSummonsToCourtOfAppeals(
      theCase,
      deliveredAppealCase,
      deliveredSummons,
      user,
    )

  it('sends the robot a link to the frozen PDF', async () => {
    const result = await deliver()

    // Twenty-four hours, the default the robot gets for a case file.
    expect(mockAwsS3Service.getSignedUrl).toHaveBeenCalledWith(
      CaseType.INDICTMENT,
      key,
      86400,
      true,
      name,
    )
    expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
      user,
      caseId,
      summonsId,
      AppealCaseType.VERDICT,
      '100/2026',
      'APPEAL_SUMMONS',
      name,
      url,
      sentToCourtOfAppealsDate,
    )
    expect(mockPdfService.getAppealSummonsPdf).not.toHaveBeenCalled()
    expect(name).not.toContain('/')
    expect(result).toEqual({ delivered: true })
  })

  it('stores the PDF again before sending a link to it when it is missing', async () => {
    const pdf = Buffer.from('appeal-summons-pdf')

    ;(mockAwsS3Service.objectExists as jest.Mock).mockResolvedValueOnce(false)
    ;(mockPdfService.getAppealSummonsPdf as jest.Mock).mockResolvedValueOnce(
      pdf,
    )

    const result = await deliver()

    expect(mockPdfService.getAppealSummonsPdf).toHaveBeenCalledWith(
      theCase,
      user,
      summons,
    )
    expect(mockPdfService.uploadAppealSummonsPdf).toHaveBeenCalledWith(
      theCase,
      summonsId,
      pdf,
    )
    expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalled()
    expect(result).toEqual({ delivered: true })
  })

  it('does not deliver a summons that has not been confirmed', async () => {
    const result = await deliver({
      ...summons,
      hash: undefined,
    } as AppealSummons)

    expect(mockAwsS3Service.getSignedUrl).not.toHaveBeenCalled()
    expect(mockCourtService.updateAppealCaseWithFile).not.toHaveBeenCalled()
    expect(result).toEqual({ delivered: false })
  })

  it('does not deliver a summons that has not been sent to the court of appeals', async () => {
    const result = await deliver({
      ...summons,
      sentToCourtOfAppealsDate: undefined,
    } as AppealSummons)

    expect(mockCourtService.updateAppealCaseWithFile).not.toHaveBeenCalled()
    expect(result).toEqual({ delivered: false })
  })

  it('does not deliver before the appeal has a case number', async () => {
    const result = await deliver(summons, {
      ...appealCase,
      appealCaseNumber: undefined,
    } as AppealCase)

    expect(mockCourtService.updateAppealCaseWithFile).not.toHaveBeenCalled()
    expect(result).toEqual({ delivered: false })
  })

  it('reports a failed robot email as not delivered', async () => {
    ;(
      mockCourtService.updateAppealCaseWithFile as jest.Mock
    ).mockRejectedValueOnce(new Error('Some error'))

    const result = await deliver()

    expect(result).toEqual({ delivered: false })
  })
})
