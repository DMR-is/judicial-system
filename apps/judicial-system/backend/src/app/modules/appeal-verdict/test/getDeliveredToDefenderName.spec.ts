import { NotFoundException } from '@nestjs/common'

import { createTestingAppealVerdictModule } from './createTestingAppealVerdictModule'

import { AppealVerdict, Defendant } from '../../repository'
import { AppealVerdictService } from '../appealVerdict.service'

describe('AppealVerdictService - getDeliveredToDefenderName', () => {
  let appealVerdictService: AppealVerdictService
  let mockGetByNationalId: jest.Mock

  const defendant = {
    appealDefenderName: 'Appeal Defender',
    defenderName: 'District Defender',
  } as Defendant

  beforeEach(async () => {
    jest.resetAllMocks()

    const { appealVerdictService: service, lawyerRegistryService } =
      await createTestingAppealVerdictModule()

    appealVerdictService = service
    mockGetByNationalId = lawyerRegistryService.getByNationalId as jest.Mock
  })

  it('uses the lawyer the verdict was served on', async () => {
    mockGetByNationalId.mockResolvedValue({ name: 'Registered Lawyer' })

    const name = await appealVerdictService.getDeliveredToDefenderName(
      defendant,
      { deliveredToDefenderNationalId: '0101010101' } as AppealVerdict,
    )

    expect(mockGetByNationalId).toHaveBeenCalledWith('0101010101')
    expect(name).toBe('Registered Lawyer')
  })

  it('names no one when the registry does not hold the lawyer', async () => {
    mockGetByNationalId.mockRejectedValue(new NotFoundException())

    const name = await appealVerdictService.getDeliveredToDefenderName(
      defendant,
      { deliveredToDefenderNationalId: '0101010101' } as AppealVerdict,
    )

    expect(name).toBeUndefined()
  })

  it('throws when the registry lookup fails for another reason', async () => {
    const error = new Error('Connection lost')
    mockGetByNationalId.mockRejectedValue(error)

    await expect(
      appealVerdictService.getDeliveredToDefenderName(defendant, {
        deliveredToDefenderNationalId: '0101010101',
      } as AppealVerdict),
    ).rejects.toBe(error)
  })

  it('falls back to the appeal defender', async () => {
    const name = await appealVerdictService.getDeliveredToDefenderName(
      defendant,
      {} as AppealVerdict,
    )

    expect(mockGetByNationalId).not.toHaveBeenCalled()
    expect(name).toBe('Appeal Defender')
  })

  it('falls back to the district defender without an appeal defender', async () => {
    const name = await appealVerdictService.getDeliveredToDefenderName(
      { defenderName: 'District Defender' } as Defendant,
      {} as AppealVerdict,
    )

    expect(name).toBe('District Defender')
  })
})
