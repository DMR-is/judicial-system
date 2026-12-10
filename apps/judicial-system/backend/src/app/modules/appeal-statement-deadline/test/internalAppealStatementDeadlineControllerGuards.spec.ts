import { TokenGuard } from '@judicial/judicial-system/auth'
import { indictmentCases } from '@judicial/judicial-system/types'

import { verifyGuards } from '../../../test'
import { AppealCaseExistsGuard } from '../../appeal-case/guards/appealCaseExists.guard'
import { CaseExistsGuard, CaseTypeGuard } from '../../case'
import { InternalAppealStatementDeadlineController } from '../internalAppealStatementDeadline.controller'

describe('InternalAppealStatementDeadlineController - Top-level guards', () => {
  verifyGuards(InternalAppealStatementDeadlineController, undefined, [
    TokenGuard,
  ])
})

// The delivery only reads the case. AppealCaseExistsGuard resolves the appeal
// from the case CaseExistsGuard put on the request, and the deadline is then
// looked up among that appeal's own.
describe('InternalAppealStatementDeadlineController - deliverStatementDeadlineToCourtOfAppeals', () => {
  verifyGuards(
    InternalAppealStatementDeadlineController,
    'deliverStatementDeadlineToCourtOfAppeals',
    [CaseExistsGuard, CaseTypeGuard, AppealCaseExistsGuard],
    [{ guard: CaseTypeGuard, prop: { allowedCaseTypes: indictmentCases } }],
  )
})
