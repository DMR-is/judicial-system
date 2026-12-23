import { v4 as uuid } from 'uuid'

import {
  AppealCaseType,
  CaseType,
  InstitutionType,
  User,
  UserRole,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { createTestingAppealSummonsModule } from './createTestingAppealSummonsModule'

import { AwsS3Service } from '../../aws-s3'
import { PdfService } from '../../case'
import { CourtService } from '../../court'
import {
  AppealCase,
  AppealSummons,
  AppealSummonsServiceRecipient,
  Case,
} from '../../repository'
import { AppealSummonsService } from '../appealSummons.service'

describe('AppealSummonsService - Deliver service certificate to court of appeals', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const summonsId = uuid()
  const defendantId = uuid()
  const civilClaimantId = uuid()
  const user = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    courtCaseNumber: 'S-1/2026',
    defendants: [{ id: defendantId, name: 'Ákærði Prófsson' }],
    civilClaimants: [{ id: civilClaimantId, name: 'Kröfuhafi Prófsdóttir' }],
  } as Case

  const appealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber: '100/2026',
  } as AppealCase

  const summons = {
    id: summonsId,
    caseId,
    appealCaseId,
    sentToCourtOfAppealsDate: new Date('2026-06-08T10:00:00.000Z'),
  } as AppealSummons

  const serviceDate = new Date('2026-06-06T10:00:00.000Z')

  const defendantService = {
    id: uuid(),
    appealSummonsId: summonsId,
    defendantId,
    serviceStatus: VerdictServiceStatus.IN_PERSON,
    serviceDate,
  } as AppealSummonsServiceRecipient

  const civilClaimantService = {
    ...defendantService,
    id: uuid(),
    defendantId: undefined,
    civilClaimantId,
  } as AppealSummonsServiceRecipient

  const pdf = Buffer.from('service-certificate-pdf')
  const url = 'https://s3.dummy.dd/service-certificate'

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
    ;(
      mockPdfService.getAppealSummonsServiceCertificatePdf as jest.Mock
    ).mockResolvedValue(pdf)
    ;(mockAwsS3Service.getSignedUrlForRobot as jest.Mock).mockResolvedValue(url)
    ;(mockCourtService.updateAppealCaseWithFile as jest.Mock).mockResolvedValue(
      {},
    )
  })

  // The slash of the court case number cannot be part of a file name.
  it.each([
    [
      'a defendant',
      defendantService,
      'Birtingarvottorð áfrýjunarstefnu í máli S-1_2026 - Ákærði Prófsson.pdf',
    ],
    [
      'a civil claimant',
      civilClaimantService,
      'Birtingarvottorð áfrýjunarstefnu í máli S-1_2026 - Kröfuhafi Prófsdóttir.pdf',
    ],
  ])(
    'sends the robot a link to a newly stored certificate of %s',
    async (_, service, name) => {
      const key = `${caseId}/appealSummons/${summonsId}/serviceCertificate/${service.id}.pdf`

      const result =
        await appealSummonsService.deliverAppealSummonsServiceCertificateToCourtOfAppeals(
          theCase,
          appealCase,
          summons,
          service,
          user,
        )

      expect(
        mockPdfService.uploadAppealSummonsServiceCertificatePdf,
      ).toHaveBeenCalledWith(theCase, key, pdf)
      expect(mockAwsS3Service.getSignedUrlForRobot).toHaveBeenCalledWith(
        CaseType.INDICTMENT,
        key,
        name,
      )
      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        service.id,
        AppealCaseType.VERDICT,
        '100/2026',
        'APPEAL_SUMMONS_SERVICE_CERTIFICATE',
        name,
        url,
        serviceDate,
      )
      expect(result).toEqual({ delivered: true })
    },
  )

  it.each([
    [
      'the appeal has no case number',
      { ...appealCase, appealCaseNumber: undefined } as AppealCase,
      summons,
      defendantService,
    ],
    [
      'the summons has not been sent to the court of appeals',
      appealCase,
      { ...summons, sentToCourtOfAppealsDate: undefined } as AppealSummons,
      defendantService,
    ],
    [
      'the service failed',
      appealCase,
      summons,
      {
        ...defendantService,
        serviceStatus: VerdictServiceStatus.FAILED,
      } as AppealSummonsServiceRecipient,
    ],
  ])(
    'sends nothing when %s',
    async (_, deliveredAppealCase, deliveredSummons, service) => {
      const result =
        await appealSummonsService.deliverAppealSummonsServiceCertificateToCourtOfAppeals(
          theCase,
          deliveredAppealCase,
          deliveredSummons,
          service,
          user,
        )

      expect(mockCourtService.updateAppealCaseWithFile).not.toHaveBeenCalled()
      expect(result).toEqual({ delivered: false })
    },
  )

  it('reports a failed robot email as not delivered', async () => {
    ;(
      mockCourtService.updateAppealCaseWithFile as jest.Mock
    ).mockRejectedValueOnce(new Error('Some error'))

    const result =
      await appealSummonsService.deliverAppealSummonsServiceCertificateToCourtOfAppeals(
        theCase,
        appealCase,
        summons,
        defendantService,
        user,
      )

    expect(result).toEqual({ delivered: false })
  })
})
