import { v4 as uuid } from 'uuid'

import {
  AppealCaseType,
  AppealEventType,
  CaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { CourtService } from '../../../court'
import { AppealCase, Case } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (theCase: Case, appealCase: AppealCase) => Promise<Then>

describe('InternalCaseController - Deliver prosecution to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const defendantId = uuid()

  const appealProsecutor = {
    nationalId: uuid(),
    name: uuid(),
    title: uuid(),
    mobileNumber: uuid(),
    email: 'appeal.prosecutor@dummy.dd',
    institution: { name: uuid() },
  }
  const indictmentReviewer = {
    nationalId: uuid(),
    name: uuid(),
    title: uuid(),
    mobileNumber: uuid(),
    email: 'reviewer@dummy.dd',
    institution: { name: uuid() },
  }

  const appealEvent = (
    eventType: AppealEventType,
    userRole: UserRole,
    created: string,
  ) => ({ eventType, userRole, defendantId, created })

  const prosecutionAppealEvent = appealEvent(
    AppealEventType.APPEALED,
    UserRole.PROSECUTOR,
    '2026-06-01T10:00:00.000Z',
  )
  const defenceAppealEvent = appealEvent(
    AppealEventType.APPEALED,
    UserRole.DEFENDER,
    '2026-06-01T11:00:00.000Z',
  )

  const buildCase = (prosecutors: Partial<Case> = {}) =>
    ({ id: caseId, type: CaseType.INDICTMENT, ...prosecutors } as Case)

  const buildAppealCase = (
    appealEventLogs: ReturnType<typeof appealEvent>[],
    appealType = AppealCaseType.VERDICT,
  ) =>
    ({
      id: appealCaseId,
      appealCaseNumber,
      appealType,
      appealEventLogs,
    } as unknown as AppealCase)

  const expectedProsecutor = (prosecutor: typeof appealProsecutor) => ({
    nationalId: prosecutor.nationalId,
    name: prosecutor.name,
    title: prosecutor.title,
    institutionName: prosecutor.institution.name,
    mobileNumber: prosecutor.mobileNumber,
    email: prosecutor.email,
  })

  let mockCourtService: CourtService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, internalCaseController } =
      await createTestingCaseModule()

    mockCourtService = courtService
    const mockUpdate =
      mockCourtService.updateVerdictAppealCaseWithProsecution as jest.Mock
    mockUpdate.mockResolvedValue(uuid())

    givenWhenThen = async (theCase: Case, appealCase: AppealCase) => {
      const then = {} as Then

      try {
        then.result =
          await internalCaseController.deliverProsecutionToCourtOfAppeals(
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

  describe('the appeal prosecutor is assigned', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildCase({ appealProsecutor, indictmentReviewer } as Partial<Case>),
        buildAppealCase([prosecutionAppealEvent]),
      )
    })

    it('should deliver the appeal prosecutor', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedProsecutor(appealProsecutor),
        true,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('only the indictment reviewer is known', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildCase({ indictmentReviewer } as Partial<Case>),
        buildAppealCase([prosecutionAppealEvent]),
      )
    })

    it('should deliver the indictment reviewer', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedProsecutor(indictmentReviewer),
        true,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('no prosecutor is known', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildCase(),
        buildAppealCase([prosecutionAppealEvent]),
      )
    })

    it('should deliver the prosecution without a prosecutor', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).toHaveBeenCalledWith(user, caseId, appealCaseNumber, undefined, true)
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('only the defence appealed', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildCase({ appealProsecutor } as Partial<Case>),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should say the prosecution did not appeal', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedProsecutor(appealProsecutor),
        false,
      )
    })
  })

  describe('the prosecution withdrew its appeal', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildCase({ appealProsecutor } as Partial<Case>),
        buildAppealCase([
          prosecutionAppealEvent,
          defenceAppealEvent,
          appealEvent(
            AppealEventType.APPEAL_WITHDRAWN,
            UserRole.PROSECUTOR,
            '2026-06-02T10:00:00.000Z',
          ),
        ]),
      )
    })

    it('should say the prosecution did not appeal', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedProsecutor(appealProsecutor),
        false,
      )
    })
  })

  describe('the appeal is not a verdict appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildCase({ appealProsecutor } as Partial<Case>),
        buildAppealCase([prosecutionAppealEvent], AppealCaseType.RULING),
      )
    })

    it('should send nothing', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithProsecution,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('the delivery fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockUpdate =
        mockCourtService.updateVerdictAppealCaseWithProsecution as jest.Mock
      mockUpdate.mockRejectedValueOnce(new Error('Some error'))

      then = await givenWhenThen(
        buildCase({ appealProsecutor } as Partial<Case>),
        buildAppealCase([prosecutionAppealEvent]),
      )
    })

    it('should return not delivered', () => {
      expect(then.result).toEqual({ delivered: false })
    })
  })
})
