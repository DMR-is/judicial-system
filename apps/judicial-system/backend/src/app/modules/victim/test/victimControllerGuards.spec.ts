import { JwtAuthUserGuard, RolesGuard } from '@judicial/judicial-system/auth'
import { investigationCases } from '@judicial/judicial-system/types'

import { verifyGuards } from '../../../test'
import {
  CaseTypeGuard,
  MinimalCaseExistsForUpdateGuard,
  MinimalCaseWriteGuard,
} from '../../case'
import { ValidateVictimGuard } from '../guards/validateVictim.guard'
import { VictimWriteGuard } from '../guards/victimWrite.guard'
import { VictimController } from '../victim.controller'

describe('VictimController - Top-level guards', () => {
  verifyGuards(
    VictimController,
    undefined,
    [
      JwtAuthUserGuard,
      RolesGuard,
      MinimalCaseExistsForUpdateGuard,
      CaseTypeGuard,
      MinimalCaseWriteGuard,
      ValidateVictimGuard,
      VictimWriteGuard,
    ],
    [{ guard: CaseTypeGuard, prop: { allowedCaseTypes: investigationCases } }],
  )
})

describe('VictimController - Create', () => {
  verifyGuards(VictimController, 'create', [])
})

describe('VictimController - Update', () => {
  verifyGuards(VictimController, 'update', [])
})

describe('VictimController - Delete', () => {
  verifyGuards(VictimController, 'delete', [])
})
