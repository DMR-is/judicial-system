import { JwtAuthUserGuard, RolesGuard } from '@judicial/judicial-system/auth'
import { indictmentCases } from '@judicial/judicial-system/types'

import { verifyGuards } from '../../../../test'
import {
  CaseExistsForUpdateGuard,
  CaseTypeGuard,
  CaseWriteGuard,
} from '../../../case'
import { CourtSessionController } from '../../courtSession.controller'

// The declared order. courtSessionGuardChain.spec.ts runs it.
describe('CourtSessionController - Top-level guards', () => {
  verifyGuards(
    CourtSessionController,
    undefined,
    [
      JwtAuthUserGuard,
      RolesGuard,
      CaseExistsForUpdateGuard,
      CaseTypeGuard,
      CaseWriteGuard,
    ],
    [{ guard: CaseTypeGuard, prop: { allowedCaseTypes: indictmentCases } }],
  )
})
