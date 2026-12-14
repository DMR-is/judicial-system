import { RolesGuard } from '@judicial/judicial-system/auth'

import { verifyGuards } from '../../../../test'
import { CaseExistsForUpdateGuard, CaseWriteGuard } from '../../../case'
import { FileController } from '../../file.controller'
import { CreateAppealCaseFileGuard } from '../../guards/createAppealCaseFile.guard'

describe('FileController - Create case file guards', () => {
  verifyGuards(FileController, 'createCaseFile', [
    RolesGuard,
    CaseExistsForUpdateGuard,
    CaseWriteGuard,
    CreateAppealCaseFileGuard,
  ])
})
