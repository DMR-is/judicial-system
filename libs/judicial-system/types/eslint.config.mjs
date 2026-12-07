import eslintPluginSimpleImportSort from 'eslint-plugin-simple-import-sort'

import baseConfig from '../../../eslint.config.mjs'

export default [
  ...baseConfig,
  { plugins: { 'simple-import-sort': eslintPluginSimpleImportSort } },
  {
    rules: {
      eqeqeq: ['error', 'always'],
      'simple-import-sort/imports': [
        'error',
        {
          groups: [
            ['^\\w', '@(?!nestjs|judicial)'],
            ['^@nestjs'],
            ['^@judicial/(?!judicial-system)'],
            ['^@judicial/judicial-system'],
            [
              '^\\.\\.(?!/?$)',
              '^\\.\\./?$',
              '^\\./(?=.*/)(?!/?$)',
              '^\\.(?!/?$)',
              '^\\./?$',
            ],
          ],
        },
      ],
    },
  },
]
