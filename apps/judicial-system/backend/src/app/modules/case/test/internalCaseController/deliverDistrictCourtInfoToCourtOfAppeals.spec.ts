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

type GivenWhenThen = (appealCase: AppealCase) => Promise<Then>

describe('InternalCaseController - Deliver district court info to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const courtName = 'Héraðsdómur Reykjavíkur'
  const judgeName = 'Dómari Dómarason'
  const judgeEmail = 'domari@omnitrix.is'
  const courtCaseNumber = 'S-123/2026'
  const rulingDate = randomDate()

  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    court: { name: courtName },
    judge: { name: judgeName, email: judgeEmail },
    courtCaseNumber,
    rulingDate,
  } as Case

  const verdictAppealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
  } as AppealCase

  let mockCourtService: CourtService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, internalCaseController } =
      await createTestingCaseModule()

    mockCourtService = courtService
    const mockUpdateVerdictAppealCaseWithDistrictCourtInfo =
      mockCourtService.updateVerdictAppealCaseWithDistrictCourtInfo as jest.Mock
    mockUpdateVerdictAppealCaseWithDistrictCourtInfo.mockResolvedValue(uuid())

    givenWhenThen = async (appealCase: AppealCase) => {
      const then = {} as Then

      try {
        then.result =
          await internalCaseController.deliverDistrictCourtInfoToCourtOfAppeals(
            caseId,
            appealCaseId,
            theCase,
            appealCase,
            { user },
          )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('district court info delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(verdictAppealCase)
    })

    it('should return success', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDistrictCourtInfo,
      ).toHaveBeenCalledWith(user, caseId, appealCaseId, appealCaseNumber, {
        districtCourtName: courtName,
        districtCourtJudgeName: judgeName,
        districtCourtJudgeEmail: judgeEmail,
        districtCourtCaseNumber: courtCaseNumber,
        districtCourtRulingDate: rulingDate,
      })
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('district court info delivery fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockUpdateVerdictAppealCaseWithDistrictCourtInfo =
        mockCourtService.updateVerdictAppealCaseWithDistrictCourtInfo as jest.Mock
      mockUpdateVerdictAppealCaseWithDistrictCourtInfo.mockRejectedValueOnce(
        new Error('Some error'),
      )

      then = await givenWhenThen(verdictAppealCase)
    })

    it('should return failure', () => {
      expect(then.result).toEqual({ delivered: false })
    })
  })

  describe('not a verdict appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({
        ...verdictAppealCase,
        appealType: AppealCaseType.RULING,
      } as AppealCase)
    })

    it('should send nothing and return success', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDistrictCourtInfo,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    })
  })
})
