import { Module } from '@nestjs/common'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import { courtPublicationsClientModuleConfig } from './courtPublicationsClient.config'
import {
  CourtPublicationsClientService,
  CourtPublicationsClientServiceImplementation,
  CourtPublicationsClientServiceUnavailableImplementation,
} from './courtPublicationsClient.service'

const getUnavailableReason = (
  config: ConfigType<typeof courtPublicationsClientModuleConfig>,
): string | undefined => {
  if (config.blocked) {
    return 'The court publications integration is blocked'
  }

  const missing = [
    ['XROAD_CLIENT_ID', config.clientId],
    ['XROAD_COURT_PUBLICATIONS_API_PATH', config.apiPath],
    ['COURT_PUBLICATIONS_USERNAME', config.username],
    ['COURT_PUBLICATIONS_PASSWORD', config.password],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name)

  return missing.length > 0
    ? `The court publications integration is not configured, missing ${missing.join(
        ', ',
      )}`
    : undefined
}

const courtPublicationsClientProvider = {
  provide: CourtPublicationsClientService,
  useFactory: (
    config: ConfigType<typeof courtPublicationsClientModuleConfig>,
    logger: Logger,
  ): CourtPublicationsClientService => {
    const unavailableReason = getUnavailableReason(config)

    if (unavailableReason) {
      logger.info(unavailableReason)

      return new CourtPublicationsClientServiceUnavailableImplementation(
        unavailableReason,
      )
    }

    return new CourtPublicationsClientServiceImplementation(config, logger)
  },
  inject: [courtPublicationsClientModuleConfig.KEY, LOGGER_PROVIDER],
}

@Module({
  providers: [courtPublicationsClientProvider],
  exports: [courtPublicationsClientProvider],
})
export class CourtPublicationsClientModule {}
