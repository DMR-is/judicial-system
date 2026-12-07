import { Inject, Injectable } from '@nestjs/common'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import { type Lawyer } from '@judicial/judicial-system/types'

import { BackendService } from '../backend'

@Injectable()
export class DefenderService {
  constructor(
    private readonly backendService: BackendService,
    @Inject(LOGGER_PROVIDER)
    private readonly logger: Logger,
  ) {}

  getLawyers(): Promise<Lawyer[]> {
    return this.backendService.getLawyers()
  }
}
