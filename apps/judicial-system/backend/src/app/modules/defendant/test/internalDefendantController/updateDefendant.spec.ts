import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { ForbiddenException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealEventType,
  DefenderChoice,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingDefendantModule } from '../createTestingDefendantModule'

import { runInRequestContext } from '../../../../test'
import {
  AppealCase,
  Case,
  Defendant,
  DefendantRepositoryService,
} from '../../../repository'
import { InternalUpdateDefendantDto } from '../../dto/internalUpdateDefendant.dto'

interface Then {
  result?: Defendant
  error?: Error
}

type GivenWhenThen = (
  defendant: Defendant,
  update: InternalUpdateDefendantDto,
  caseOverrides?: Partial<Case>,
) => Promise<Then>

describe('InternalDefendantController - Update defendant', () => {
  const caseId = uuid()
  const defendantId = uuid()
  const defendantNationalId = uuid()
  let mockDefendantRepositoryService: DefendantRepositoryService
  let mockQueuedMessages: Message[]
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const {
      queuedMessagesAfterCommit,
      sequelize,
      defendantRepositoryService,
      internalDefendantController,
    } = await createTestingDefendantModule()

    mockQueuedMessages = queuedMessagesAfterCommit

    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    mockDefendantRepositoryService = defendantRepositoryService
    const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
    mockUpdate.mockRejectedValue(new Error('Some error'))

    givenWhenThen = async (defendant, update, caseOverrides = {}) => {
      const then: Then = {}

      // Guards do not execute in controller unit tests, so the request
      // context the handler takes its transaction from is set up here.
      try {
        await runInRequestContext(async () => {
          then.result = await internalDefendantController.updateDefendant(
            caseId,
            defendantNationalId,
            { id: caseId, defendants: [defendant], ...caseOverrides } as Case,
            defendant,
            update,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('update defendant', () => {
    const update = { defenderName: 'somevalue' } as InternalUpdateDefendantDto
    const defendant = {
      id: defendantId,
      nationalId: defendantNationalId,
    } as Defendant
    const updatedDefendant = {
      id: defendantId,
      nationalId: defendantNationalId,
      ...update,
    }
    let then: Then

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValue(updatedDefendant)

      then = await givenWhenThen(defendant, update)
    })

    it('should update the defendant', async () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        { ...update },
        { transaction },
      )
      expect(then.result).toEqual(updatedDefendant)
    })
  })

  // A district court defender the defendant chooses through the digital
  // mailbox is not confirmed by the district court, and the court of appeals
  // robot is only told of a confirmed defender. It keeps the one it has.
  describe('the defendant changes their defender on a verdict appeal', () => {
    const appealCaseId = uuid()
    const defendant = {
      id: defendantId,
      nationalId: defendantNationalId,
      defenderChoice: DefenderChoice.CHOOSE,
      defenderNationalId: '0000000001',
      defenderName: 'Héraðsverjandi Prófsson',
      isDefenderChoiceConfirmed: true,
    } as Defendant
    const update = {
      defenderChoice: DefenderChoice.CHOOSE,
      defenderNationalId: '0000000002',
      defenderName: 'Annar Prófsson',
    } as InternalUpdateDefendantDto
    // The same defender chosen again, with details the lawyer register has
    // changed since. The district court's confirmation stands.
    const sameDefenderUpdate = {
      defenderChoice: DefenderChoice.CHOOSE,
      defenderNationalId: defendant.defenderNationalId,
      defenderName: defendant.defenderName,
      defenderEmail: 'annar@dummy.dd',
    } as InternalUpdateDefendantDto
    const buildVerdictAppealCase = (
      appealCaseNumber: string | undefined = '100/2026',
      appealedDefendantId = defendantId,
    ) =>
      ({
        id: appealCaseId,
        appealCaseNumber,
        appealEventLogs: [
          {
            defendantId: appealedDefendantId,
            eventType: AppealEventType.APPEALED,
            userRole: UserRole.DEFENDER,
            created: new Date('2026-06-01T10:00:00Z'),
          },
        ],
      } as unknown as AppealCase)

    const defendantMessages = () =>
      mockQueuedMessages.filter(
        (message) =>
          message.type === MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
      )

    const updateDefender = (
      before: Defendant,
      defenderUpdate = update,
      verdictAppealCase = buildVerdictAppealCase(),
    ) => {
      // The service takes the district court's confirmation back before it
      // saves, so the saved row is built from what it saves.
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockImplementationOnce(
        (_caseId: string, _defendantId: string, saved: Partial<Defendant>) =>
          Promise.resolve({ ...before, ...saved }),
      )

      return givenWhenThen(before, defenderUpdate, { verdictAppealCase })
    }

    it('should send the defendant, without a user, when the confirmed defender is reached differently', async () => {
      const then = await updateDefender(defendant, sameDefenderUpdate)

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([
        {
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
          user: undefined,
          caseId,
          elementId: [appealCaseId, defendantId],
        },
      ])
    })

    it('should send nothing before the court of appeals has a number', async () => {
      const numberless = buildVerdictAppealCase()
      numberless.appealCaseNumber = undefined

      await updateDefender(defendant, sameDefenderUpdate, numberless)

      expect(defendantMessages()).toEqual([])
    })

    it('should send nothing for a defendant the appeal does not concern', async () => {
      await updateDefender(
        defendant,
        sameDefenderUpdate,
        buildVerdictAppealCase('100/2026', uuid()),
      )

      expect(defendantMessages()).toEqual([])
    })

    it('should take the confirmation back and send nothing when the confirmed defender is replaced', async () => {
      const then = await updateDefender(defendant)

      expect(then.error).toBeUndefined()
      expect(then.result).toEqual(
        expect.objectContaining({
          defenderName: update.defenderName,
          isDefenderChoiceConfirmed: false,
        }),
      )
      expect(defendantMessages()).toEqual([])
    })

    it('should send nothing when a defender that was not confirmed is replaced', async () => {
      const then = await updateDefender({
        ...defendant,
        isDefenderChoiceConfirmed: false,
      } as Defendant)

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([])
    })

    it('should send nothing while the appeal defender is confirmed', async () => {
      await updateDefender({
        ...defendant,
        appealDefenderName: 'Áfrýjunarverjandi Prófsson',
        isAppealDefenderConfirmed: true,
      } as Defendant)

      expect(defendantMessages()).toEqual([])
    })
  })

  describe('requested appeal defender wish', () => {
    const defendant = {
      id: defendantId,
      nationalId: defendantNationalId,
    } as Defendant

    it('writes a first WAIVE wish', async () => {
      const update: InternalUpdateDefendantDto = {
        requestedAppealDefenderChoice: DefenderChoice.WAIVE,
      }
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValue({ ...defendant, ...update })

      const then = await givenWhenThen(defendant, update)

      expect(then.error).toBeUndefined()
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        update,
        { transaction },
      )
    })

    it('writes a first CHOOSE wish', async () => {
      const update: InternalUpdateDefendantDto = {
        requestedAppealDefenderChoice: DefenderChoice.CHOOSE,
        requestedAppealDefenderNationalId: '0000000000',
        requestedAppealDefenderName: 'Lára Lögmann',
      }
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValue({ ...defendant, ...update })

      const then = await givenWhenThen(defendant, update)

      expect(then.error).toBeUndefined()
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        update,
        { transaction },
      )
    })

    it('refuses a second wish', async () => {
      const then = await givenWhenThen(
        {
          ...defendant,
          requestedAppealDefenderChoice: DefenderChoice.WAIVE,
        } as Defendant,
        { requestedAppealDefenderChoice: DefenderChoice.CHOOSE },
      )

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(then.error?.message).toBe(
        'Appeal defender choice can no longer be changed',
      )
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })

    it('refuses a wish after the court has confirmed appeal counsel', async () => {
      const then = await givenWhenThen(
        {
          ...defendant,
          isAppealDefenderConfirmed: true,
          appealDefenderName: 'Court Defender',
        } as Defendant,
        { requestedAppealDefenderChoice: DefenderChoice.WAIVE },
      )

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })

    it('does not block an update that touches no wish field', async () => {
      const update: InternalUpdateDefendantDto = {
        defenderName: 'District Defender',
      }
      const lockedDefendant = {
        ...defendant,
        requestedAppealDefenderChoice: DefenderChoice.WAIVE,
        isAppealDefenderConfirmed: true,
      } as Defendant
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValue({ ...lockedDefendant, ...update })

      const then = await givenWhenThen(lockedDefendant, update)

      expect(then.error).toBeUndefined()
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        update,
        { transaction },
      )
    })
  })
})
