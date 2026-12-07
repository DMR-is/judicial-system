import { v4 as uuid } from 'uuid'

import { AppealCaseType, CaseType, User } from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { CourtService } from '../../../court'
import { AppealCase, Case } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (appealCase: AppealCase) => Promise<Then>

describe('InternalCaseController - Deliver assigned roles to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const appealAssistantId = uuid()
  const appealJudge1Id = uuid()
  const appealJudge2Id = uuid()
  const appealJudge3Id = uuid()
  const appealJudge4Id = uuid()
  const appealAssistantNationalId = uuid()
  const appealAssistantName = uuid()
  const appealJudge1NationalId = uuid()
  const appealJudge1Name = uuid()
  const appealJudge2NationalId = uuid()
  const appealJudge2Name = uuid()
  const appealJudge3NationalId = uuid()
  const appealJudge3Name = uuid()
  const appealJudge4NationalId = uuid()
  const appealJudge4Name = uuid()

  const theCase = {
    id: caseId,
    type: CaseType.CUSTODY,
  } as Case

  // The bench is stored in order; the robot gets every judge, presiding first.
  // Only a verdict appeal can seat more than three judges.
  const appealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
    appealAssistantId,
    appealAssistant: {
      nationalId: appealAssistantNationalId,
      name: appealAssistantName,
    },
    appealJudges: [
      {
        displayOrder: 2,
        userId: appealJudge3Id,
        user: { nationalId: appealJudge3NationalId, name: appealJudge3Name },
      },
      {
        displayOrder: 0,
        userId: appealJudge1Id,
        user: { nationalId: appealJudge1NationalId, name: appealJudge1Name },
      },
      {
        displayOrder: 1,
        userId: appealJudge2Id,
        user: { nationalId: appealJudge2NationalId, name: appealJudge2Name },
      },
      {
        displayOrder: 3,
        userId: appealJudge4Id,
        user: { nationalId: appealJudge4NationalId, name: appealJudge4Name },
      },
    ],
  } as unknown as AppealCase

  let mockCourtService: CourtService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, internalCaseController } =
      await createTestingCaseModule()

    mockCourtService = courtService
    const mockUpdateAppealCaseWithAssignedRoles =
      mockCourtService.updateAppealCaseWithAssignedRoles as jest.Mock
    mockUpdateAppealCaseWithAssignedRoles.mockResolvedValue(uuid())

    givenWhenThen = async (appealCase: AppealCase) => {
      const then = {} as Then

      await internalCaseController
        .deliverAssignedRolesToCourtOfAppeals(
          caseId,
          appealCaseId,
          theCase,
          appealCase,
          {
            user,
          },
        )
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  describe('assigned roles delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(appealCase)
    })

    it('should deliver every seated judge in display order', () => {
      expect(
        mockCourtService.updateAppealCaseWithAssignedRoles,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        appealAssistantNationalId,
        appealAssistantName,
        [
          {
            nationalId: appealJudge1NationalId,
            name: appealJudge1Name,
          },
          {
            nationalId: appealJudge2NationalId,
            name: appealJudge2Name,
          },
          {
            nationalId: appealJudge3NationalId,
            name: appealJudge3Name,
          },
          {
            nationalId: appealJudge4NationalId,
            name: appealJudge4Name,
          },
        ],
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('assigned roles of a ruling appeal delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({
        ...appealCase,
        appealType: AppealCaseType.RULING,
        appealJudges: appealCase.appealJudges?.filter(
          (judge) => judge.userId !== appealJudge4Id,
        ),
      } as AppealCase)
    })

    it('should pass the ruling appeal type to the court service', () => {
      expect(
        mockCourtService.updateAppealCaseWithAssignedRoles,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        AppealCaseType.RULING,
        appealCaseNumber,
        appealAssistantNationalId,
        appealAssistantName,
        [
          {
            nationalId: appealJudge1NationalId,
            name: appealJudge1Name,
          },
          {
            nationalId: appealJudge2NationalId,
            name: appealJudge2Name,
          },
          {
            nationalId: appealJudge3NationalId,
            name: appealJudge3Name,
          },
        ],
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })
})
