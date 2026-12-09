import baseConfig from '../../../eslint.config.mjs'
import nx from '@nx/eslint-plugin'

export default [
  ...baseConfig,
  ...nx.configs['flat/react'],
  {
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@judicial/island-ui/core',
              message:
                'Cannot self reference library. Please us a relative import within @judicial/island-ui/core',
            },
          ],
        },
      ],
    },
  },
]
