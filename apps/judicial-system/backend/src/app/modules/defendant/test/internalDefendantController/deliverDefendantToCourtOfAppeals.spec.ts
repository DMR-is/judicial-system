import { v4 as uuid } from 'uuid'

import { NotFoundException } from '@nestjs/common'

import {
  AppealCaseType,
  AppealEventType,
  CaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingDefendantModule } from '../createTestingDefendantModule'

import { CourtService } from '../../../court'
import { LawyerRegistryService } from '../../../lawyer-registry'
import { AppealCase, Case, Defendant } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

type GivenWhenThen = (
  defendant: Defendant,
  appealCase: AppealCase,
  withoutUser?: boolean,
) => Promise<Then>

describe('InternalDefendantController - Deliver defendant to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = '100/2026'
  const defendantId = uuid()

  const districtDefender = {
    defenderNationalId: '0000000001',
    defenderName: 'Héraðsverjandi Prófsson',
    defenderEmail: 'heradsverjandi@dummy.dd',
    defenderPhoneNumber: '0000001',
    isDefenderChoiceConfirmed: true,
  }
  const appealDefender = {
    appealDefenderNationalId: '0000000002',
    appealDefenderName: 'Áfrýjunarverjandi Prófsson',
    appealDefenderEmail: 'afryjunarverjandi@dummy.dd',
    appealDefenderPhoneNumber: '0000002',
  }
  const practice = 'Lögmannsstofan Prófun'

  const buildDefendant = (fields: Partial<Defendant> = {}) =>
    ({
      id: defendantId,
      caseId,
      nationalId: '0000000000',
      name: 'Ákærði Prófsson',
      ...fields,
    } as Defendant)

  const appealEvent = (
    eventType: AppealEventType,
    userRole: UserRole,
    created: string,
  ) => ({ eventType, userRole, defendantId, created: new Date(created) })

  const defenceAppealEvent = appealEvent(
    AppealEventType.APPEALED,
    UserRole.DEFENDER,
    '2026-06-01T10:00:00.000Z',
  )
  const prosecutionAppealEvent = appealEvent(
    AppealEventType.APPEALED,
    UserRole.PROSECUTOR,
    '2026-06-01T11:00:00.000Z',
  )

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

  const theCase = { id: caseId, type: CaseType.INDICTMENT } as Case

  const expectedDefendant = {
    id: defendantId,
    nationalId: '0000000000',
    name: 'Ákærði Prófsson',
  }

  let mockCourtService: CourtService
  let mockLawyerRegistryService: LawyerRegistryService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { courtService, lawyerRegistryService, internalDefendantController } =
      await createTestingDefendantModule()

    mockCourtService = courtService
    mockLawyerRegistryService = lawyerRegistryService
    const mockUpdate =
      mockCourtService.updateVerdictAppealCaseWithDefendant as jest.Mock
    mockUpdate.mockResolvedValue(uuid())
    const mockGetByNationalId =
      mockLawyerRegistryService.getByNationalId as jest.Mock
    mockGetByNationalId.mockResolvedValue({ practice })

    givenWhenThen = async (
      defendant: Defendant,
      appealCase: AppealCase,
      withoutUser = false,
    ) => {
      const then = {} as Then

      try {
        then.result =
          await internalDefendantController.deliverDefendantToCourtOfAppeals(
            caseId,
            appealCaseId,
            defendantId,
            theCase,
            appealCase,
            defendant,
            withoutUser ? {} : { user },
          )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('the district court defender represents the defendant', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should look up the defender firm', () => {
      expect(mockLawyerRegistryService.getByNationalId).toHaveBeenCalledWith(
        districtDefender.defenderNationalId,
      )
    })

    it('should deliver the defendant with the district court defender', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        {
          name: districtDefender.defenderName,
          nationalId: districtDefender.defenderNationalId,
          email: districtDefender.defenderEmail,
          phoneNumber: districtDefender.defenderPhoneNumber,
          practice,
        },
        true,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  const expectedDistrictDefender = {
    name: districtDefender.defenderName,
    nationalId: districtDefender.defenderNationalId,
    email: districtDefender.defenderEmail,
    phoneNumber: districtDefender.defenderPhoneNumber,
    practice,
  }

  // E.g. a defender the defendant chose through the digital mailbox after the
  // verdict. The robot is only told of a defender a court has confirmed.
  describe('the district court has not confirmed its defender', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant({
          ...districtDefender,
          isDefenderChoiceConfirmed: false,
        }),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the defendant without a defender', () => {
      expect(mockLawyerRegistryService.getByNationalId).not.toHaveBeenCalled()
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        undefined,
        true,
      )
    })
  })

  // E.g. the defender the public prosecution office registered with the
  // appeal. The robot is told of it once the court of appeals confirms it.
  describe('an appeal defender is recorded but not confirmed', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant({ ...districtDefender, ...appealDefender }),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the district court defender', () => {
      expect(mockLawyerRegistryService.getByNationalId).toHaveBeenCalledWith(
        districtDefender.defenderNationalId,
      )
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        expectedDistrictDefender,
        true,
      )
    })
  })

  describe('the appeal defender is confirmed', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant({
          ...districtDefender,
          ...appealDefender,
          isAppealDefenderConfirmed: true,
        }),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should look up the appeal defender firm', () => {
      expect(mockLawyerRegistryService.getByNationalId).toHaveBeenCalledWith(
        appealDefender.appealDefenderNationalId,
      )
    })

    it('should deliver the appeal defender', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        {
          name: appealDefender.appealDefenderName,
          nationalId: appealDefender.appealDefenderNationalId,
          email: appealDefender.appealDefenderEmail,
          phoneNumber: appealDefender.appealDefenderPhoneNumber,
          practice,
        },
        true,
      )
    })
  })

  describe('a waiver is ticked but not confirmed', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant({ ...districtDefender, isAppealDefenderWaived: true }),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the district court defender', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        expectedDistrictDefender,
        true,
      )
    })
  })

  describe('the waiver is confirmed', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant({
          ...districtDefender,
          ...appealDefender,
          isAppealDefenderWaived: true,
          isAppealDefenderConfirmed: true,
        }),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the defendant without a defender', () => {
      expect(mockLawyerRegistryService.getByNationalId).not.toHaveBeenCalled()
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        undefined,
        true,
      )
    })
  })

  describe('no defender is named', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant(),
        buildAppealCase([prosecutionAppealEvent]),
      )
    })

    it('should deliver the defendant without a defender, not appealing', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        undefined,
        false,
      )
    })
  })

  describe('the defender is not in the lawyer register', () => {
    let then: Then

    beforeEach(async () => {
      const mockGetByNationalId =
        mockLawyerRegistryService.getByNationalId as jest.Mock
      mockGetByNationalId.mockRejectedValueOnce(new NotFoundException())

      then = await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the defender without a firm', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        {
          name: districtDefender.defenderName,
          nationalId: districtDefender.defenderNationalId,
          email: districtDefender.defenderEmail,
          phoneNumber: districtDefender.defenderPhoneNumber,
          practice: undefined,
        },
        true,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('the lawyer register has no firm for the defender', () => {
    beforeEach(async () => {
      const mockGetByNationalId =
        mockLawyerRegistryService.getByNationalId as jest.Mock
      mockGetByNationalId.mockResolvedValueOnce({ practice: '' })

      await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should deliver the defender without a firm', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        expect.objectContaining({ practice: undefined }),
        true,
      )
    })
  })

  describe('the lawyer register lookup fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockGetByNationalId =
        mockLawyerRegistryService.getByNationalId as jest.Mock
      mockGetByNationalId.mockRejectedValueOnce(new Error('Some error'))

      then = await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should not deliver the defendant without a firm', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).not.toHaveBeenCalled()
    })

    it('should return not delivered', () => {
      expect(then.result).toEqual({ delivered: false })
    })
  })

  describe('the defendant withdrew their appeal', () => {
    beforeEach(async () => {
      await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([
          defenceAppealEvent,
          prosecutionAppealEvent,
          appealEvent(
            AppealEventType.APPEAL_WITHDRAWN,
            UserRole.DEFENDER,
            '2026-06-02T10:00:00.000Z',
          ),
        ]),
      )
    })

    it('should say the defendant did not appeal', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        expect.objectContaining({ name: districtDefender.defenderName }),
        false,
      )
    })
  })

  // A change the defendant made through the digital mailbox has no user.
  describe('the delivery has no user', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildDefendant(),
        buildAppealCase([defenceAppealEvent]),
        true,
      )
    })

    it('should deliver the defendant all the same', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).toHaveBeenCalledWith(
        undefined,
        caseId,
        appealCaseNumber,
        expectedDefendant,
        undefined,
        true,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('the appeal is not a verdict appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent], AppealCaseType.RULING),
      )
    })

    it('should send nothing', () => {
      expect(
        mockCourtService.updateVerdictAppealCaseWithDefendant,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('the delivery fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockUpdate =
        mockCourtService.updateVerdictAppealCaseWithDefendant as jest.Mock
      mockUpdate.mockRejectedValueOnce(new Error('Some error'))

      then = await givenWhenThen(
        buildDefendant(districtDefender),
        buildAppealCase([defenceAppealEvent]),
      )
    })

    it('should return not delivered', () => {
      expect(then.result).toEqual({ delivered: false })
    })
  })
})
