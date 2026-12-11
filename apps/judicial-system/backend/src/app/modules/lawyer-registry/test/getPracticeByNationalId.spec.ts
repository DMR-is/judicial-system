import type { Logger } from '@judicial/logging'

import type { LawyerRegistryRepositoryService } from '../../repository'
import { LawyerRegistryService } from '../lawyerRegistry.service'

describe('LawyerRegistryService - getPracticeByNationalId', () => {
  const nationalId = '0000000000'

  let findByNationalId: jest.Mock
  let service: LawyerRegistryService

  beforeEach(() => {
    findByNationalId = jest.fn()

    const config = {
      lawyerRegistryAPI: 'https://lmfi.test/api',
      lawyerRegistryAPIKey: 'key',
      includeTestLawyers: false,
    }
    const repository = {
      findByNationalId,
    } as unknown as LawyerRegistryRepositoryService
    const logger = { debug: jest.fn(), error: jest.fn() } as unknown as Logger

    service = new LawyerRegistryService(config, repository, logger)
  })

  it('gives no practice without a national id', async () => {
    await expect(service.getPracticeByNationalId(undefined)).resolves.toBe(
      undefined,
    )
    await expect(service.getPracticeByNationalId(null)).resolves.toBe(undefined)
    expect(findByNationalId).not.toHaveBeenCalled()
  })

  it('gives the practice of a lawyer in the registry', async () => {
    findByNationalId.mockResolvedValue({ practice: 'Lögmannsstofan Prófun' })

    await expect(service.getPracticeByNationalId(nationalId)).resolves.toBe(
      'Lögmannsstofan Prófun',
    )
    expect(findByNationalId).toHaveBeenCalledWith(nationalId)
  })

  it('gives no practice for a lawyer who is not in the registry', async () => {
    findByNationalId.mockResolvedValue(null)

    await expect(service.getPracticeByNationalId(nationalId)).resolves.toBe(
      undefined,
    )
  })

  it('throws any other failure of the lookup', async () => {
    const error = new Error('Database unavailable')
    findByNationalId.mockRejectedValue(error)

    await expect(service.getPracticeByNationalId(nationalId)).rejects.toBe(
      error,
    )
  })
})
