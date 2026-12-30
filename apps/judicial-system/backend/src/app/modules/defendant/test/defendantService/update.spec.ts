import { Transaction } from 'sequelize'

import { BadRequestException } from '@nestjs/common'

import {
  AppealCaseState,
  AppealEventType,
  CaseType,
  DefendantEventType,
  PunishmentType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingDefendantModule } from '../createTestingDefendantModule'

import {
  Case,
  Defendant,
  DefendantEventLogRepositoryService,
  DefendantRepositoryService,
} from '../../../repository'
import { DefendantService } from '../../defendant.service'
import { UpdateDefendantDto } from '../../dto/updateDefendant.dto'

interface Then {
  result?: Defendant
  error?: Error
}

type GivenWhenThen = (
  defendant: Defendant,
  update: UpdateDefendantDto,
) => Promise<Then>

describe('DefendantService - update', () => {
  const theCase = { id: 'case-id', type: CaseType.CUSTODY } as Case
  const user = { id: 'user-id' } as User
  const transaction = {} as Transaction

  let mockDefendantRepositoryService: DefendantRepositoryService
  let mockDefendantEventLogRepositoryService: DefendantEventLogRepositoryService
  let defendantService: DefendantService
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const testingModule = await createTestingDefendantModule()

    mockDefendantRepositoryService = testingModule.defendantRepositoryService
    mockDefendantEventLogRepositoryService =
      testingModule.defendantEventLogRepositoryService
    defendantService = testingModule.defendantService

    givenWhenThen = async (
      defendant: Defendant,
      update: UpdateDefendantDto,
    ) => {
      const then: Then = {}

      try {
        then.result = await defendantService.update(
          theCase,
          defendant,
          update,
          user,
          transaction,
        )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('when defenderNationalId is null', () => {
    const defendant = {
      id: 'defendant-id',
      caseId: theCase.id,
      defenderNationalId: '0101302399',
      defenderName: 'Defender Name',
    } as Defendant
    const update = {
      defenderNationalId: null,
    } as unknown as UpdateDefendantDto
    const updatedDefendant = { ...defendant } as unknown as Defendant
    let then: Then

    beforeEach(async () => {
      ;(
        mockDefendantRepositoryService.update as jest.Mock
      ).mockResolvedValueOnce(updatedDefendant)

      then = await givenWhenThen(defendant, update)
    })

    it('should strip defenderNationalId from the update', () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        theCase.id,
        defendant.id,
        {},
        { transaction },
      )
      expect(then.result).toEqual(updatedDefendant)
    })
  })

  describe('when defenderNationalId and defenderName are both set to null', () => {
    const defendant = {
      id: 'defendant-id',
      caseId: theCase.id,
      defenderNationalId: '0101302399',
      defenderName: 'Defender Name',
      defenderEmail: 'defender@example.com',
      defenderPhoneNumber: '5551234',
    } as Defendant
    const update = {
      defenderNationalId: null,
      defenderName: null,
    } as unknown as UpdateDefendantDto
    const updatedDefendant = {
      ...defendant,
      defenderName: null,
    } as unknown as Defendant
    let then: Then

    beforeEach(async () => {
      ;(
        mockDefendantRepositoryService.update as jest.Mock
      ).mockResolvedValueOnce(updatedDefendant)

      then = await givenWhenThen(defendant, update)
    })

    it('should strip defenderNationalId but preserve defenderName', () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        theCase.id,
        defendant.id,
        { defenderName: null },
        { transaction },
      )
      expect(then.result).toEqual(updatedDefendant)
    })
  })

  describe('when all defender fields are set to null', () => {
    const defendant = {
      id: 'defendant-id',
      caseId: theCase.id,
      defenderNationalId: '0101302399',
      defenderName: 'Defender Name',
      defenderEmail: 'defender@example.com',
      defenderPhoneNumber: '5551234',
    } as Defendant
    const update = {
      defenderNationalId: null,
      defenderName: null,
      defenderEmail: null,
      defenderPhoneNumber: null,
    } as unknown as UpdateDefendantDto
    const updatedDefendant = { ...defendant, ...update } as unknown as Defendant
    let then: Then

    beforeEach(async () => {
      ;(
        mockDefendantRepositoryService.update as jest.Mock
      ).mockResolvedValueOnce(updatedDefendant)

      then = await givenWhenThen(defendant, update)
    })

    it('should not strip defenderNationalId', () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        theCase.id,
        defendant.id,
        update,
        { transaction },
      )
      expect(then.result).toEqual(updatedDefendant)
    })
  })

  // What the prison admin recorded describes the verdict the defendant was
  // sent on. A defendant sent again - on the court of appeals verdict, after
  // the district court verdict was withdrawn - starts there afresh.
  describe('sending an indictment defendant to the prison admin', () => {
    const indictmentCase = {
      id: 'indictment-case-id',
      type: CaseType.INDICTMENT,
    } as Case
    const registered = {
      punishmentType: PunishmentType.IMPRISONMENT,
      isRegisteredInPrisonSystem: true,
    }

    const whenUpdated = async (
      defendant: Defendant,
      update: UpdateDefendantDto,
      theCase: Case = indictmentCase,
    ) => {
      ;(
        mockDefendantRepositoryService.update as jest.Mock
      ).mockResolvedValueOnce({ ...defendant, ...update })

      await defendantService.update(
        theCase,
        defendant,
        update,
        user,
        transaction,
      )
    }

    it('clears what the prison admin recorded on an earlier send', async () => {
      const defendant = {
        id: 'defendant-id',
        caseId: indictmentCase.id,
        isSentToPrisonAdmin: false,
        ...registered,
      } as Defendant

      await whenUpdated(defendant, { isSentToPrisonAdmin: true })

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        indictmentCase.id,
        defendant.id,
        {
          isSentToPrisonAdmin: true,
          punishmentType: null,
          isRegisteredInPrisonSystem: null,
        },
        { transaction },
      )
      expect(
        mockDefendantEventLogRepositoryService.create,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          defendantId: defendant.id,
          eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
        }),
        expect.anything(),
      )
    })

    it('clears it whatever the update itself says of it', async () => {
      const defendant = {
        id: 'defendant-id',
        caseId: indictmentCase.id,
        isSentToPrisonAdmin: false,
        ...registered,
      } as Defendant

      await whenUpdated(defendant, { isSentToPrisonAdmin: true, ...registered })

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        indictmentCase.id,
        defendant.id,
        {
          isSentToPrisonAdmin: true,
          punishmentType: null,
          isRegisteredInPrisonSystem: null,
        },
        { transaction },
      )
    })

    describe('on a court of appeals verdict in effect', () => {
      const appealedCase = {
        ...indictmentCase,
        verdictAppealCase: {
          appealState: AppealCaseState.COMPLETED,
          appealEventLogs: [
            {
              defendantId: 'defendant-id',
              eventType: AppealEventType.APPEALED,
              userRole: UserRole.DEFENDER,
              created: new Date('2026-01-01T10:00:00Z'),
            },
          ],
        },
      } as Case

      const defendantWith = (appealDate?: Date) =>
        ({
          id: 'defendant-id',
          caseId: indictmentCase.id,
          isSentToPrisonAdmin: false,
          appealVerdicts: [{ id: 'appeal-verdict-id', appealDate }],
        } as Defendant)

      it('is refused while the verdict is appealed to the supreme court', async () => {
        await expect(
          whenUpdated(
            defendantWith(new Date('2026-11-01T10:00:00Z')),
            { isSentToPrisonAdmin: true },
            appealedCase,
          ),
        ).rejects.toThrow(BadRequestException)

        expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
      })

      it('is accepted when the verdict is not appealed', async () => {
        await whenUpdated(
          defendantWith(),
          { isSentToPrisonAdmin: true },
          appealedCase,
        )

        expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
          indictmentCase.id,
          'defendant-id',
          expect.objectContaining({ isSentToPrisonAdmin: true }),
          { transaction },
        )
      })
    })

    // So that withdrawing by mistake loses nothing.
    it('keeps it when the defendant is withdrawn from the prison admin', async () => {
      const defendant = {
        id: 'defendant-id',
        caseId: indictmentCase.id,
        isSentToPrisonAdmin: true,
        ...registered,
      } as Defendant

      await whenUpdated(defendant, { isSentToPrisonAdmin: false })

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        indictmentCase.id,
        defendant.id,
        { isSentToPrisonAdmin: false },
        { transaction },
      )
    })

    it('keeps it when a defendant already sent is saved as sent', async () => {
      const defendant = {
        id: 'defendant-id',
        caseId: indictmentCase.id,
        isSentToPrisonAdmin: true,
        ...registered,
      } as Defendant

      await whenUpdated(defendant, { isSentToPrisonAdmin: true })

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        indictmentCase.id,
        defendant.id,
        { isSentToPrisonAdmin: true },
        { transaction },
      )
      expect(
        mockDefendantEventLogRepositoryService.create,
      ).not.toHaveBeenCalled()
    })

    it('keeps what the prison admin records on a defendant who is sent', async () => {
      const defendant = {
        id: 'defendant-id',
        caseId: indictmentCase.id,
        isSentToPrisonAdmin: true,
      } as Defendant

      await whenUpdated(defendant, registered)

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        indictmentCase.id,
        defendant.id,
        registered,
        { transaction },
      )
    })
  })
})
