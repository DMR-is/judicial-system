import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { createTestingVerdictModule } from '../createTestingVerdictModule'

import { EventService } from '../../../event'
import { InternalVerdictController } from '../../internalVerdict.controller'
import { VerdictService } from '../../verdict.service'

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
  let mockVerdictService: VerdictService
  let mockEventService: EventService

  beforeEach(async () => {
    const {
      internalVerdictController: controller,
      verdictService,
      eventService,
      sequelize,
    } = await createTestingVerdictModule()

    internalVerdictController = controller
    mockVerdictService = verdictService
    mockEventService = eventService

    const mockTransaction = (sequelize as Sequelize).transaction as jest.Mock
    mockTransaction.mockImplementation((fn) => fn({}))

    mockVerdictService.deliverVerdictServiceCertificatesToPolice = jest
      .fn()
      .mockResolvedValue([districtResult])
  })

  it('delivers the district court and court of appeals certificates and reports both', async () => {
    mockVerdictService.deliverAppealVerdictServiceCertificatesToPolice = jest
      .fn()
      .mockResolvedValue([appealResult])

    const result =
      await internalVerdictController.deliverVerdictServiceCertificatesToPolice()

    expect(result).toEqual([districtResult, appealResult])
    expect(
      mockEventService.postDailyVerdictServiceDeliveryEvent,
    ).toHaveBeenCalledWith([districtResult, appealResult])
  })

  it('still reports the district court certificates when the court of appeals pass fails', async () => {
    mockVerdictService.deliverAppealVerdictServiceCertificatesToPolice = jest
      .fn()
      .mockRejectedValue(new Error('Some error'))

    await expect(
      internalVerdictController.deliverVerdictServiceCertificatesToPolice(),
    ).rejects.toThrow('Some error')

    expect(
      mockEventService.postDailyVerdictServiceDeliveryEvent,
    ).toHaveBeenCalledWith([districtResult])
  })
})
