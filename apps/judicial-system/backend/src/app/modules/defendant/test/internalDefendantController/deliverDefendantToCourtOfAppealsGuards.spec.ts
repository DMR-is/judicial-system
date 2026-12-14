import { indictmentCases } from '@judicial/judicial-system/types'

import { verifyGuards } from '../../../../test'
import { AppealCaseExistsGuard } from '../../../appeal-case'
import { CaseExistsGuard, CaseTypeGuard } from '../../../case'
import { DefendantExistsGuard } from '../../guards/defendantExists.guard'
import { InternalDefendantController } from '../../internalDefendant.controller'

// A deliver route calls the court of appeals robot with no transaction, so it
// reads the case with the plain CaseExistsGuard - never under FOR UPDATE. The
// appeal case and the defendant are both found on that case.
describe('InternalDefendantController - Deliver defendant to court of appeals guards', () => {
  verifyGuards(
    InternalDefendantController,
    'deliverDefendantToCourtOfAppeals',
    [
      CaseExistsGuard,
      CaseTypeGuard,
      AppealCaseExistsGuard,
      DefendantExistsGuard,
    ],
    [{ guard: CaseTypeGuard, prop: { allowedCaseTypes: indictmentCases } }],
  )
})
