import { FactoryProvider } from '@nestjs/common'
import * as ConfigCatNode from '@configcat/sdk'
import { ConfigType } from '@judicial/nest/config'
import {
  FeatureFlagClient,
  createClientFactory,
} from '@judicial/feature-flags'
import { FeatureFlagConfig } from './feature-flag.config'

export const FEATURE_FLAG_CLIENT = 'FeatureFlagClient'
const createClient = createClientFactory(ConfigCatNode)

export const FeatureFlagClientProvider: FactoryProvider = {
  provide: FEATURE_FLAG_CLIENT,
  inject: [FeatureFlagConfig.KEY],
  useFactory: ({
    sdkKey,
  }: ConfigType<typeof FeatureFlagConfig>): FeatureFlagClient => {
    return createClient({ sdkKey })
  },
}
