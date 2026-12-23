import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common'

import { AppealSummons } from '../../repository'

@Injectable()
export class AppealSummonsServiceExistsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const appealSummons: AppealSummons = request.appealSummons

    if (!appealSummons) {
      throw new InternalServerErrorException('Missing appeal summons')
    }

    const serviceId = request.params.serviceId

    if (!serviceId) {
      throw new BadRequestException('Missing appeal summons service id')
    }

    const service = appealSummons.services?.find(
      (candidate) => candidate.id === serviceId,
    )

    if (!service) {
      throw new NotFoundException(
        `Service ${serviceId} not found for appeal summons ${appealSummons.id}`,
      )
    }

    request.appealSummonsService = service

    return true
  }
}
