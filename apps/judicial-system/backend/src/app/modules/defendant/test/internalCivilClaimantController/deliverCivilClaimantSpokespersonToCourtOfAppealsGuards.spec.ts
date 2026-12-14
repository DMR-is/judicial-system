import { indictmentCases } from '@judicial/judicial-system/types'

import { verifyGuards } from '../../../../test'
import { CaseExistsGuard, CaseTypeGuard } from '../../../case'
import { CivilClaimantExistsGuard } from '../../guards/civilClaimantExists.guard'
import { InternalCivilClaimantController } from '../../internalCivilClaimant.controller'

describe('InternalCivilClaimantController - Deliver civil claimant spokesperson to court of appeals guards', () => {
  verifyGuards(
    InternalCivilClaimantController,
    'deliverCivilClaimantSpokespersonToCourtOfAppeals',
    [CaseExistsGuard, CaseTypeGuard, CivilClaimantExistsGuard],
    [
      {
        guard: CaseTypeGuard,
        prop: { allowedCaseTypes: indictmentCases },
      },
    ],
  )
})
