import { v4 as uuid } from 'uuid'

import { createTestingVerdictModule } from '../createTestingVerdictModule'

import { EventService } from '../../../event'
import { InternalVerdictController } from '../../internalVerdict.controller'

describe('InternalVerdictController - deliverVerdictServiceCertificatesToPolice', () => {
  const districtResult = {
    caseId: uuid(),
    defendantId: uuid(),
    delivered: true,
    isAppealVerdict: false,
  }
  const appealResult = {
    caseId: uuid(),
    defendantId: uuid(),
    delivered: false,
    isAppealVerdict: true,
  }

  let internalVerdictController: InternalVerdictController
  let mockDeliverDistrict: jest.Mock
  let mockDeliverAppeal: jest.Mock
  let mockEventService: EventService

  beforeEach(async () => {
    const {
      internalVerdictController: controller,
      verdictService,
      eventService,
    } = await createTestingVerdictModule()

    internalVerdictController = controller
    mockEventService = eventService

    mockDeliverDistrict = jest.fn().mockResolvedValue([districtResult])
    mockDeliverAppeal = jest.fn().mockResolvedValue([appealResult])
    verdictService.deliverVerdictServiceCertificatesToPolice =
      mockDeliverDistrict
    verdictService.deliverAppealVerdictServiceCertificatesToPolice =
      mockDeliverAppeal
  })

  it('delivers the district court and court of appeals certificates and reports both', async () => {
    const result =
      await internalVerdictController.deliverVerdictServiceCertificatesToPolice()

    expect(result).toEqual([districtResult, appealResult])
    expect(
      mockEventService.postDailyVerdictServiceDeliveryEvent,
    ).toHaveBeenCalledWith([districtResult, appealResult])
  })

  it.each([
    {
      failing: 'district court',
      fail: () => mockDeliverDistrict,
      reported: [appealResult],
    },
    {
      failing: 'court of appeals',
      fail: () => mockDeliverAppeal,
      reported: [districtResult],
    },
  ])(
    'still runs and reports the other certificates when the $failing run fails',
    async ({ fail, reported }) => {
      fail().mockRejectedValue(new Error('Some error'))

      await expect(
        internalVerdictController.deliverVerdictServiceCertificatesToPolice(),
      ).rejects.toThrow('Some error')

      expect(mockDeliverDistrict).toHaveBeenCalled()
      expect(mockDeliverAppeal).toHaveBeenCalled()
      expect(
        mockEventService.postDailyVerdictServiceDeliveryEvent,
      ).toHaveBeenCalledWith(reported)
    },
  )
})
