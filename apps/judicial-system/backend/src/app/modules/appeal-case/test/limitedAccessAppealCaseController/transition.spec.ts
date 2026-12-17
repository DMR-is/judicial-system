import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { ForbiddenException } from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseTransition,
  AppealEventType,
  CaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealCaseModule } from '../createTestingAppealCaseModule'

import { nowFactory } from '../../../../factories'
import {
  getOrCreateTransaction,
  getTransactionContext,
  queueMessagesAfterCommit,
  TransactionContext,
} from '../../../../middleware'
import { runInRequestContext } from '../../../../test'
import { EventService } from '../../../event'
import {
  AppealCase,
  AppealCaseRepositoryService,
  AppealEventLogRepositoryService,
  Case,
} from '../../../repository'
import { TransitionAppealCaseDto } from '../../dto/transitionAppealCase.dto'

jest.mock('../../../../middleware/queueMessagesAfterCommit')
jest.mock('../../../../factories')

interface Then {
  result: AppealCase
  error: Error
}

type GivenWhenThen = (
  theCase: Case,
  appealCase: AppealCase,
  transition: AppealCaseTransition,
) => Promise<Then>

describe('LimitedAccessAppealCaseController - Transition', () => {
  const caseId = uuid()
  const appealCaseId = uuid()

  const defender = {
    id: uuid(),
    role: UserRole.DEFENDER,
    nationalId: '1111111111',
  } as User

  const now = new Date('2024-01-15T10:00:00Z')

  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockEventService: EventService
  let mockSequelize: Sequelize
  let transaction: Transaction
  let transactionContext: TransactionContext | undefined
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    jest.clearAllMocks()

    const {
      limitedAccessAppealCaseController,
      appealCaseRepositoryService,
      appealEventLogRepositoryService,
      eventService,
      sequelize,
    } = await createTestingAppealCaseModule()

    mockAppealCaseRepositoryService = appealCaseRepositoryService
    mockAppealEventLogRepositoryService = appealEventLogRepositoryService
    mockEventService = eventService

    const mockNowFactory = nowFactory as jest.Mock
    mockNowFactory.mockReturnValue(now)

    mockSequelize = sequelize
    transactionContext = undefined

    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    givenWhenThen = async (theCase, appealCase, transition) => {
      const then = {} as Then

      const dto: TransitionAppealCaseDto = { transition }

      const updatedAppealCase = { ...appealCase } as AppealCase
      const mockUpdate = mockAppealCaseRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedAppealCase)

      // The route is guarded by LimitedAccessCaseExistsForUpdateGuard, so the
      // request transaction is already open - and holding a lock on this case
      // row - by the time the handler runs. Guards do not execute in
      // controller unit tests, so the request context and that transaction
      // are set up here instead.
      try {
        await runInRequestContext(async () => {
          transactionContext = getTransactionContext()

          await getOrCreateTransaction(mockSequelize)

          then.result = await limitedAccessAppealCaseController.transition(
            caseId,
            appealCaseId,
            defender,
            theCase,
            appealCase,
            dto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('defence user withdraws an appeal', () => {
    const defendantId = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      defendants: [{ id: defendantId, defenderNationalId: '1111111111' }],
    } as Case
    const appealCase = {
      id: appealCaseId,
      appealState: AppealCaseState.APPEALED,
    } as AppealCase
    let then: Then

    beforeEach(async () => {
      // The defender's defendant is the only appellant.
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          eventType: AppealEventType.APPEALED,
          userRole: UserRole.DEFENDER,
          defendantId,
          created: new Date('2024-01-10T10:00:00Z'),
        },
      ])

      then = await givenWhenThen(
        theCase,
        appealCase,
        AppealCaseTransition.WITHDRAW_APPEAL,
      )
    })

    it('should move the appeal case to withdrawn in the transaction the guard opened, without opening another', () => {
      // Once, by the stand-in for LimitedAccessCaseExistsForUpdateGuard above.
      // A second call would be the handler opening a transaction of its own,
      // which would block on the guard's row lock and deadlock the request.
      expect(mockSequelize.transaction).toHaveBeenCalledTimes(1)
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
      expect(then.result).toEqual(
        expect.objectContaining({ appealState: AppealCaseState.APPEALED }),
      )
    })

    it('should queue the appeal withdrawn notification', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          caseId,
          body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
        }),
      )
    })

    it('should register the transition event rather than posting it inline', () => {
      expect(mockEventService.postEvent).not.toHaveBeenCalled()
      expect(transactionContext?.afterCommit).toHaveLength(1)
    })

    it('should post the transition event once the transaction has committed', async () => {
      await Promise.all(
        (transactionContext?.afterCommit ?? []).map((callback) => callback()),
      )

      expect(mockEventService.postEvent).toHaveBeenCalledWith(
        AppealCaseTransition.WITHDRAW_APPEAL,
        theCase,
      )
    })
  })

  // Defendants A and B share the acting defender; C has a defender of its
  // own. Each appellant of a request case withdraws only its own appeal, and
  // the appeal case stands while another appellant does.
  describe('a defender withdraws their appeal of a request case', () => {
    const defendantA = uuid()
    const defendantB = uuid()
    const defendantC = uuid()
    const appealedAt = new Date('2024-01-10T10:00:00Z')
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      defendants: [
        { id: defendantA, defenderNationalId: '1111111111' },
        { id: defendantB, defenderNationalId: '1111111111' },
        { id: defendantC, defenderNationalId: '2222222222' },
      ],
    } as Case
    const appealCase = {
      id: appealCaseId,
      appealState: AppealCaseState.APPEALED,
    } as AppealCase

    const appealed = (fields: Record<string, unknown>) => ({
      eventType: AppealEventType.APPEALED,
      created: appealedAt,
      ...fields,
    })
    const withdrawn = (fields: Record<string, unknown>) => ({
      eventType: AppealEventType.APPEAL_WITHDRAWN,
      created: new Date('2024-01-12T10:00:00Z'),
      ...fields,
    })
    const defenceAppealed = (defendantId: string) =>
      appealed({ userRole: UserRole.DEFENDER, defendantId })

    const givenEvents = (events: unknown[]) =>
      (
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue(events)

    const withdrawnEventFor = (defendantId: string) => [
      expect.objectContaining({
        appealCaseId,
        eventType: AppealEventType.APPEAL_WITHDRAWN,
        userRole: UserRole.DEFENDER,
        defendantId,
      }),
      { transaction },
    ]

    describe('while a defendant of another defender still appeals', () => {
      let then: Then

      beforeEach(async () => {
        givenEvents([
          defenceAppealed(defendantA),
          defenceAppealed(defendantB),
          defenceAppealed(defendantC),
        ])

        then = await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should read the appeal events in the transaction', () => {
        expect(
          mockAppealEventLogRepositoryService.findAllForAppealCase,
        ).toHaveBeenCalledWith(appealCaseId, { transaction })
      })

      it('should record a withdrawal for each of their own defendants, and for no one else', () => {
        const create = mockAppealEventLogRepositoryService.create as jest.Mock

        expect(create).toHaveBeenCalledTimes(2)
        expect(create).toHaveBeenCalledWith(...withdrawnEventFor(defendantA))
        expect(create).toHaveBeenCalledWith(...withdrawnEventFor(defendantB))
      })

      it('should leave the appeal standing - no transition, no notification', () => {
        expect(then.error).toBeUndefined()
        expect(then.result).toBe(appealCase)
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
        expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
      })
    })

    describe('while only the prosecution still appeals', () => {
      beforeEach(async () => {
        givenEvents([
          appealed({ userRole: UserRole.PROSECUTOR }),
          defenceAppealed(defendantA),
        ])

        await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should withdraw their own appeal and leave the appeal standing', () => {
        expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
          ...withdrawnEventFor(defendantA),
        )
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
        expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
      })
    })

    describe('as the last appellant standing', () => {
      beforeEach(async () => {
        givenEvents([
          defenceAppealed(defendantA),
          defenceAppealed(defendantC),
          withdrawn({ userRole: UserRole.DEFENDER, defendantId: defendantC }),
        ])

        await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should withdraw the appeal case and queue the withdrawn notification', () => {
        expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
          ...withdrawnEventFor(defendantA),
        )
        expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
          appealCaseId,
          expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
          { transaction },
        )
        expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
          expect.objectContaining({
            body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
          }),
        )
      })
    })

    describe('on an appeal recorded before appeals were kept per defendant', () => {
      beforeEach(async () => {
        givenEvents([appealed({ userRole: UserRole.DEFENDER })])

        await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should withdraw only their own defendants, the appeal standing for the other', () => {
        const create = mockAppealEventLogRepositoryService.create as jest.Mock

        expect(create).toHaveBeenCalledTimes(2)
        expect(create).toHaveBeenCalledWith(...withdrawnEventFor(defendantA))
        expect(create).toHaveBeenCalledWith(...withdrawnEventFor(defendantB))
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      })
    })

    describe('when only a defendant of another defender appeals', () => {
      let then: Then

      beforeEach(async () => {
        givenEvents([defenceAppealed(defendantC)])

        then = await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should be refused and change nothing', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(
          mockAppealEventLogRepositoryService.create,
        ).not.toHaveBeenCalled()
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      })
    })

    describe('after already withdrawing, while another defendant still appeals', () => {
      let then: Then

      beforeEach(async () => {
        givenEvents([
          defenceAppealed(defendantA),
          defenceAppealed(defendantC),
          withdrawn({ userRole: UserRole.DEFENDER, defendantId: defendantA }),
        ])

        then = await givenWhenThen(
          theCase,
          appealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should be refused and change nothing', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(
          mockAppealEventLogRepositoryService.create,
        ).not.toHaveBeenCalled()
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      })
    })

    describe('once the court of appeals has completed the appeal', () => {
      let then: Then

      beforeEach(async () => {
        givenEvents([defenceAppealed(defendantA), defenceAppealed(defendantC)])

        then = await givenWhenThen(
          theCase,
          {
            ...appealCase,
            appealState: AppealCaseState.COMPLETED,
          } as AppealCase,
          AppealCaseTransition.WITHDRAW_APPEAL,
        )
      })

      it('should be refused, also while another appellant would keep the appeal standing', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(
          mockAppealEventLogRepositoryService.create,
        ).not.toHaveBeenCalled()
      })
    })
  })

  describe('ruling-order appeals queue case notifications', () => {
    const theCase = { id: caseId, type: CaseType.INDICTMENT } as Case
    const appealCase = {
      id: appealCaseId,
      appealState: AppealCaseState.APPEALED,
      rulingFileId: uuid(),
    } as AppealCase

    beforeEach(async () => {
      await givenWhenThen(
        theCase,
        appealCase,
        AppealCaseTransition.WITHDRAW_APPEAL,
      )
    })

    it('should still transition the appeal case', () => {
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
    })

    it('should queue the withdrawn notification for the ruling-order appeal', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          caseId,
          elementId: appealCaseId,
          body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
        }),
      )
    })
  })
})
