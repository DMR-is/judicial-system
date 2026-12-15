import { JwtAuthUserGuard, RolesGuard } from '@judicial/judicial-system/auth'
import { indictmentCases } from '@judicial/judicial-system/types'

import { prisonSystemStaffRule } from '../../../../guards'
import { verifyGuards, verifyRolesRules } from '../../../../test'
import { CaseExistsGuard } from '../../guards/caseExists.guard'
import { CaseReadGuard } from '../../guards/caseRead.guard'
import { CaseTypeGuard } from '../../guards/caseType.guard'
import { LimitedAccessCaseController } from '../../limitedAccessCase.controller'

describe('LimitedAccessCaseController - Get court of appeals verdict sent to prison admin pdf', () => {
  verifyGuards(
    LimitedAccessCaseController,
    'getAppealVerdictSentToPrisonAdminPdf',
    [
      JwtAuthUserGuard,
      RolesGuard,
      CaseExistsGuard,
      CaseTypeGuard,
      CaseReadGuard,
    ],
    [{ guard: CaseTypeGuard, prop: { allowedCaseTypes: indictmentCases } }],
  )

  verifyRolesRules(
    LimitedAccessCaseController,
    'getAppealVerdictSentToPrisonAdminPdf',
    [prisonSystemStaffRule],
  )
})
