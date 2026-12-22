import { RolesGuard } from '@judicial/judicial-system/auth'

import { verifyGuards, verifyInterceptors } from '../../../../test'
import {
  CaseExistsForUpdateGuard,
  CaseOriginalAncestorInterceptor,
  CaseWriteGuard,
} from '../../../case'
import { FileController } from '../../file.controller'

describe('FileController - Delete police digital case file guards', () => {
  verifyGuards(FileController, 'deletePoliceDigitalCaseFile', [
    RolesGuard,
    CaseExistsForUpdateGuard,
    CaseWriteGuard,
  ])

  verifyInterceptors(FileController, 'deletePoliceDigitalCaseFile', [
    CaseOriginalAncestorInterceptor,
  ])
})
