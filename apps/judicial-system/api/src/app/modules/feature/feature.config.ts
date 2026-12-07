import { defineConfig } from '@judicial/nest/config'

import { splitStringByComma } from '@judicial/judicial-system/formatters'

export const featureModuleConfig = defineConfig({
  name: 'FeatureModule',
  load: (env) => ({
    hiddenFeatures: splitStringByComma(env.optional('HIDDEN_FEATURES')),
  }),
})
