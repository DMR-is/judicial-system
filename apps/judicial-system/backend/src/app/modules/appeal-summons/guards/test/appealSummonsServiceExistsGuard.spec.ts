import {
  BadRequestException,
  ExecutionContext,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common'

import { AppealSummons, Case } from '../../../repository'
import { AppealSummonsServiceExistsGuard } from '../appealSummonsServiceExists.guard'

describe('AppealSummonsServiceExistsGuard', () => {
  const guard = new AppealSummonsServiceExistsGuard()

  const buildContext = (request: unknown) =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext)

  const service = { id: 'service_id' }
  const appealSummons = {
    id: 'summons_id',
    services: [{ id: 'first_service_id' }, service],
  } as AppealSummons
  const otherSummons = {
    id: 'other_summons_id',
    services: [{ id: 'other_service_id' }],
  } as AppealSummons
  const theCase = {
    id: 'case_id',
    verdictAppealCase: { appealSummonses: [appealSummons, otherSummons] },
  } as Case

  it('should resolve the service record on the summons', () => {
    const request = {
      case: theCase,
      appealSummons,
      params: { serviceId: 'service_id' },
    }

    expect(guard.canActivate(buildContext(request))).toBe(true)
    expect(request).toHaveProperty('appealSummonsService', service)
  })

  it('should throw when the service belongs to another summons on the case', () => {
    expect(() =>
      guard.canActivate(
        buildContext({
          case: theCase,
          appealSummons,
          params: { serviceId: 'other_service_id' },
        }),
      ),
    ).toThrow(NotFoundException)
  })

  it('should throw when no service id is given', () => {
    expect(() =>
      guard.canActivate(buildContext({ appealSummons, params: {} })),
    ).toThrow(BadRequestException)
  })

  it('should throw when the summons is missing', () => {
    expect(() =>
      guard.canActivate(buildContext({ params: { serviceId: 'service_id' } })),
    ).toThrow(InternalServerErrorException)
  })
})
