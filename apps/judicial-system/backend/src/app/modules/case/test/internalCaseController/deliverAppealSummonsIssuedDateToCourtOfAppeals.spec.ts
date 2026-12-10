import { v4 as uuid } from 'uuid'

import { AppealCaseType, CaseType, User } from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { CourtService } from '../../../court'
import { AppealCase, AppealSummons, Case } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (appealCase: AppealCase) => Promise<Then>

describe('InternalCaseController - Deliver appeal summons issued date to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const firstConfirmedDate = new Date('2026-05-20T13:00:00.000Z')
  const laterConfirmedDate = new Date('2026-05-27T09:00:00.000Z')

  const theCase = { id: caseId, type: CaseType.INDICTMENT } as Case

  const verdictAppealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
    appealSummonses: [
      {
        id: uuid(),
        confirmedDate: laterConfirmedDate,
        sentToCourtOfAppealsDate: new Date('2026-05-28T09:00:00.000Z'),
      },
      {
        id: uuid(),
        confirmedDate: firstConfirmedDate,
        sentToCourtOfAppealsDate: new Date('2026-05-21T09:00:00.000Z'),
      },
    ] as AppealSummons[],
  } as AppealCase

  let mockCourtService: CourtService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, internalCaseController } =
      await createTestingCaseModule()

    mockCourtService = courtService
    const mockUpdateVerdictAppealCaseWithAppealSummonsIssuedDate =
      mockCourtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate as jest.Mock
    mockUpdateVerdictAppealCaseWithAppealSummonsIssuedDate.mockResolvedValue(
      uuid(),
    )

    givenWhenThen = async (appealCase: AppealCase) => {
      const then = {} as Then

      try {
        then.result =
          await internalCaseController.deliverAppealSummonsIssuedDateToCourtOfAppeals(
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

  describe('appeal summons issued date delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(verdictAppealCase)
    })

    it('should send the earliest confirmed date and return success', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseId,
        appealCaseNumber,
        firstConfirmedDate,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('appeal summons issued date delivery fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockUpdateVerdictAppealCaseWithAppealSummonsIssuedDate =
        mockCourtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate as jest.Mock
      mockUpdateVerdictAppealCaseWithAppealSummonsIssuedDate.mockRejectedValueOnce(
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
        mockCourtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('no summons both confirmed and sent', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({
        ...verdictAppealCase,
        appealSummonses: [
          { id: uuid(), confirmedDate: firstConfirmedDate },
          {
            id: uuid(),
            sentToCourtOfAppealsDate: new Date('2026-05-21T09:00:00.000Z'),
          },
        ] as AppealSummons[],
      } as AppealCase)
    })

    it('should send nothing and return success', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithAppealSummonsIssuedDate,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    })
  })
})
