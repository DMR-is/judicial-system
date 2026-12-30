import { JwtAuthUserGuard, RolesGuard } from '@judicial/judicial-system/auth'
import { indictmentCases } from '@judicial/judicial-system/types'

import {
  prisonSystemStaffRule,
  publicProsecutorStaffRule,
} from '../../../guards'
import { verifyGuards, verifyRolesRules } from '../../../test'
import {
  CaseCompletedGuard,
  CaseExistsForUpdateGuard,
  CaseExistsGuard,
  CaseReadGuard,
  CaseTypeGuard,
  CaseWriteGuard,
} from '../../case'
import { DefendantExistsGuard } from '../../defendant'
import { AppealVerdictController } from '../appealVerdict.controller'
import { DefendantAppealVerdictExistsGuard } from '../guards/defendantAppealVerdictExists.guard'

const indictmentCaseType = [
  { guard: CaseTypeGuard, prop: { allowedCaseTypes: indictmentCases } },
]

describe('AppealVerdictController - Top-level guards', () => {
  verifyGuards(AppealVerdictController, undefined, [
    JwtAuthUserGuard,
    RolesGuard,
  ])
})

describe('AppealVerdictController - update guards', () => {
  verifyGuards(
    AppealVerdictController,
    'update',
    [CaseExistsForUpdateGuard, CaseTypeGuard, CaseWriteGuard],
    indictmentCaseType,
  )
})

describe('AppealVerdictController - update roles', () => {
  verifyRolesRules(AppealVerdictController, 'update', [
    publicProsecutorStaffRule,
  ])
})

// Sync opens its own transaction after LOKE polls: no case lock.
describe('AppealVerdictController - syncServiceStatuses guards', () => {
  verifyGuards(
    AppealVerdictController,
    'syncServiceStatuses',
    [CaseExistsGuard, CaseTypeGuard, CaseWriteGuard],
    indictmentCaseType,
  )
})

describe('AppealVerdictController - syncServiceStatuses roles', () => {
  verifyRolesRules(AppealVerdictController, 'syncServiceStatuses', [
    publicProsecutorStaffRule,
  ])
})

describe('AppealVerdictController - confirmServiceDecision guards', () => {
  verifyGuards(
    AppealVerdictController,
    'confirmServiceDecision',
    [CaseExistsForUpdateGuard, CaseTypeGuard, CaseWriteGuard],
    indictmentCaseType,
  )
})

describe('AppealVerdictController - confirmServiceDecision roles', () => {
  verifyRolesRules(AppealVerdictController, 'confirmServiceDecision', [
    publicProsecutorStaffRule,
  ])
})

describe('AppealVerdictController - clearServiceDecisionConfirmation guards', () => {
  verifyGuards(
    AppealVerdictController,
    'clearServiceDecisionConfirmation',
    [CaseExistsForUpdateGuard, CaseTypeGuard, CaseWriteGuard],
    indictmentCaseType,
  )
})

describe('AppealVerdictController - clearServiceDecisionConfirmation roles', () => {
  verifyRolesRules(
    AppealVerdictController,
    'clearServiceDecisionConfirmation',
    [publicProsecutorStaffRule],
  )
})

// Recording an acquittal locks the case row, as the send does.
describe('AppealVerdictController - updateAcquittal guards', () => {
  verifyGuards(
    AppealVerdictController,
    'updateAcquittal',
    [
      CaseExistsForUpdateGuard,
      CaseTypeGuard,
      CaseWriteGuard,
      DefendantExistsGuard,
      CaseCompletedGuard,
    ],
    indictmentCaseType,
  )
})

// Only the public prosecution office keeps this record: no prosecutor and no
// court role may write it.
describe('AppealVerdictController - updateAcquittal roles', () => {
  verifyRolesRules(AppealVerdictController, 'updateAcquittal', [
    publicProsecutorStaffRule,
  ])
})

// Marking a verdict as appealed to the supreme court takes the same locks and
// the same role as recording an acquittal.
describe('AppealVerdictController - updateSupremeCourtAppeal guards', () => {
  verifyGuards(
    AppealVerdictController,
    'updateSupremeCourtAppeal',
    [
      CaseExistsForUpdateGuard,
      CaseTypeGuard,
      CaseWriteGuard,
      DefendantExistsGuard,
      CaseCompletedGuard,
    ],
    indictmentCaseType,
  )
})

describe('AppealVerdictController - updateSupremeCourtAppeal roles', () => {
  verifyRolesRules(AppealVerdictController, 'updateSupremeCourtAppeal', [
    publicProsecutorStaffRule,
  ])
})

// Read only: the certificate is generated from the stored appeal verdict.
describe('AppealVerdictController - getServiceCertificatePdf guards', () => {
  verifyGuards(
    AppealVerdictController,
    'getServiceCertificatePdf',
    [
      CaseExistsGuard,
      CaseTypeGuard,
      CaseReadGuard,
      DefendantExistsGuard,
      DefendantAppealVerdictExistsGuard,
      CaseCompletedGuard,
    ],
    indictmentCaseType,
  )
})

// The same readers as the district verdict service certificate.
describe('AppealVerdictController - getServiceCertificatePdf roles', () => {
  verifyRolesRules(AppealVerdictController, 'getServiceCertificatePdf', [
    publicProsecutorStaffRule,
    prisonSystemStaffRule,
  ])
})
