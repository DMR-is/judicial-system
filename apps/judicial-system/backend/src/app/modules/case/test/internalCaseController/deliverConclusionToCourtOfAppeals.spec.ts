import { v4 as uuid } from 'uuid'

import { AppealCaseType, CaseType, User } from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { randomDate } from '../../../../test'
import { CourtService } from '../../../court'
import { AppealCase, Case } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (appealType: AppealCaseType) => Promise<Then>

describe('InternalCaseController - Deliver conclusion to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const appealRulingDecision = uuid()
  const appealRulingDate = randomDate()

  const theCase = {
    id: caseId,
    type: CaseType.CUSTODY,
  } as Case

  const appealCase = {
    id: appealCaseId,
    appealCaseNumber,
    appealRulingDecision,
    appealRulingDate,
  } as unknown as AppealCase

  let mockCourtService: CourtService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, internalCaseController } =
      await createTestingCaseModule()

    mockCourtService = courtService
    const mockUpdateAppealCaseWithConclusion =
      mockCourtService.updateAppealCaseWithConclusion as jest.Mock
    mockUpdateAppealCaseWithConclusion.mockResolvedValue(uuid())

    givenWhenThen = async (appealType: AppealCaseType) => {
      const then = {} as Then

      await internalCaseController
        .deliverConclusionToCourtOfAppeals(
          caseId,
          appealCaseId,
          theCase,
          { ...appealCase, appealType } as AppealCase,
          {
            user,
          },
        )
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  describe.each([AppealCaseType.RULING, AppealCaseType.VERDICT])(
    'conclusion of a %s appeal delivered',
    (appealType) => {
      let then: Then

      beforeEach(async () => {
        then = await givenWhenThen(appealType)
      })

      it('should pass the appeal type and return success', () => {
        expect(
          mockCourtService.updateAppealCaseWithConclusion,
        ).toHaveBeenCalledWith(
          user,
          caseId,
          appealType,
          appealCaseNumber,
          false,
          appealRulingDecision,
          appealRulingDate,
        )
        expect(then.result).toEqual({ delivered: true })
      })
    },
  )
})
