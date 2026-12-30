import { RolesGuard } from '@judicial/judicial-system/auth'
import { indictmentCases } from '@judicial/judicial-system/types'

import { verifyGuards, verifyInterceptors } from '../../../../test'
import {
  CaseExistsForUpdateGuard,
  CaseOriginalAncestorInterceptor,
  CaseTypeGuard,
  CaseWriteGuard,
} from '../../../case'
import { FileController } from '../../file.controller'

describe('FileController - Update police digital case files guards', () => {
  verifyGuards(
    FileController,
    'updatePoliceDigitalCaseFiles',
    [RolesGuard, CaseExistsForUpdateGuard, CaseTypeGuard, CaseWriteGuard],
    [
      {
        guard: CaseTypeGuard,
        prop: {
          allowedCaseTypes: indictmentCases,
        },
      },
    ],
  )

  verifyInterceptors(FileController, 'updatePoliceDigitalCaseFiles', [
    CaseOriginalAncestorInterceptor,
  ])
})
