import { v4 as uuid } from 'uuid'

import {
  AppealCaseState,
  AppealCaseType,
  CaseType,
  User,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { randomDate } from '../../../../test'
import { CourtService } from '../../../court'
import { AppealCase, Case } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (
  appealType: AppealCaseType,
  appealCaseUpdate?: Partial<AppealCase>,
) => Promise<Then>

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

    givenWhenThen = async (
      appealType: AppealCaseType,
      appealCaseUpdate: Partial<AppealCase> = {},
    ) => {
      const then = {} as Then

      await internalCaseController
        .deliverConclusionToCourtOfAppeals(
          caseId,
          appealCaseId,
          theCase,
          { ...appealCase, appealType, ...appealCaseUpdate } as AppealCase,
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
          appealCaseId,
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

  // The robot files the conclusion of a verdict appeal under the case number
  // the court registered for it.
  describe('conclusion of a verdict appeal without a case number', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(AppealCaseType.VERDICT, {
        appealCaseNumber: undefined,
      })
    })

    it('should not deliver the conclusion', () => {
      expect(
        mockCourtService.updateAppealCaseWithConclusion,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: false })
    })
  })

  describe('conclusion of a ruling appeal without a case number', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(AppealCaseType.RULING, {
        appealCaseNumber: undefined,
      })
    })

    it('should still deliver the conclusion', () => {
      expect(
        mockCourtService.updateAppealCaseWithConclusion,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseId,
        AppealCaseType.RULING,
        undefined,
        false,
        appealRulingDecision,
        appealRulingDate,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  // Delivery does not depend on the state of the appeal.
  describe('conclusion of a verdict appeal that is not completed', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(AppealCaseType.VERDICT, {
        appealState: AppealCaseState.READY_TO_COMPLETE,
      })
    })

    it('should deliver the conclusion', () => {
      expect(
        mockCourtService.updateAppealCaseWithConclusion,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseId,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        false,
        appealRulingDecision,
        appealRulingDate,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })
})
