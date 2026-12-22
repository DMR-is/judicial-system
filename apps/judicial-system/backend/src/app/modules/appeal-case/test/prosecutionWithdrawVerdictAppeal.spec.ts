import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { BadRequestException, ForbiddenException } from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseState,
  AppealCaseTransition,
  AppealCaseType,
  AppealEventType,
  CaseState,
  CaseType,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealCaseModule } from './createTestingAppealCaseModule'

import {
  getOrCreateTransaction,
  queueMessagesAfterCommit,
} from '../../../middleware'
import { runInRequestContext } from '../../../test'
import {
  AppealCase,
  AppealCaseRepositoryService,
  AppealEventLog,
  AppealEventLogRepositoryService,
  Case,
  CaseRepositoryService,
  DefendantRepositoryService,
  VerdictRepositoryService,
} from '../../repository'
import { AppealCaseController } from '../appealCase.controller'
import { TransitionAppealCaseDto } from '../dto/transitionAppealCase.dto'

jest.mock('../../../middleware/queueMessagesAfterCommit')

interface Then {
  result: AppealCase
  error: Error
}

type GivenWhenThen = (appealCase?: AppealCase, user?: User) => Promise<Then>

// The public prosecution reviewer withdraws the prosecution's appeal of one
// defendant's verdict - the review decision changed away from appealing.
//
// The withdrawal is reached only from the defendant service, when the review
// decision changes, so the service method is called directly. A transition
// withdrawing the prosecution's appeal is refused, by the roles rules and by
// the service itself.
describe('AppealCaseService - Prosecution withdraws a verdict appeal', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const otherDefendantId = uuid()
  const reviewerId = uuid()

  const reviewer = {
    id: reviewerId,
    role: UserRole.PROSECUTOR,
    nationalId: '3333333333',
    name: 'Kamilla Haralz',
    title: 'saksóknari',
    institution: {
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      name: 'Ríkissaksóknari',
    },
  } as User

  const appealCase = {
    id: appealCaseId,
    caseId,
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.APPEALED,
  } as AppealCase

  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    state: CaseState.COMPLETED,
    indictmentReviewerId: reviewerId,
    caseFiles: [],
    defendants: [
      { id: defendantId, verdicts: [{ id: uuid() }] },
      { id: otherDefendantId, verdicts: [{ id: uuid() }] },
    ],
  } as unknown as Case

  const officeUser = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    nationalId: '4444444444',
    name: 'Skrifstofa',
    title: 'skrifstofumaður',
    institution: {
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      name: 'Ríkissaksóknari',
    },
  } as User

  const event = (
    forDefendantId: string,
    eventType: AppealEventType,
    userRole: UserRole,
    created: string,
  ) =>
    ({
      defendantId: forDefendantId,
      eventType,
      userRole,
      created: new Date(created),
    } as AppealEventLog)

  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockCaseRepositoryService: CaseRepositoryService
  let mockDefendantRepositoryService: DefendantRepositoryService
  let mockVerdictRepositoryService: VerdictRepositoryService
  let mockSequelize: Sequelize
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen
  let appealCaseController: AppealCaseController

  beforeEach(async () => {
    jest.clearAllMocks()

    const {
      appealCaseController: controller,
      appealCaseService,
      appealCaseRepositoryService,
      appealEventLogRepositoryService,
      caseRepositoryService,
      defendantRepositoryService,
      verdictRepositoryService,
      sequelize,
    } = await createTestingAppealCaseModule()

    appealCaseController = controller
    mockAppealCaseRepositoryService = appealCaseRepositoryService
    mockAppealEventLogRepositoryService = appealEventLogRepositoryService
    mockCaseRepositoryService = caseRepositoryService
    mockDefendantRepositoryService = defendantRepositoryService
    mockVerdictRepositoryService = verdictRepositoryService

    mockSequelize = sequelize
    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)
    ;(
      mockCaseRepositoryService.lockByIdForUpdate as jest.Mock
    ).mockResolvedValue(true)
    ;(mockAppealCaseRepositoryService.update as jest.Mock).mockResolvedValue({
      ...appealCase,
      appealState: AppealCaseState.WITHDRAWN,
    })
    // The state is re-read under the case lock; by default it is unchanged.
    ;(mockAppealCaseRepositoryService.findById as jest.Mock).mockResolvedValue(
      appealCase,
    )

    givenWhenThen = async (anAppealCase = appealCase, user = reviewer) => {
      const then = {} as Then

      // The defendant service calls in with the transaction of the request
      // that saves the review decision.
      try {
        await runInRequestContext(async () => {
          const result =
            await appealCaseService.withdrawProsecutionVerdictAppeal(
              theCase,
              anAppealCase,
              defendantId,
              user,
              transaction,
            )

          then.result = result.appealCase
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  // The defendant's own appeal of the same verdict stands on its own.
  describe('the prosecution withdraws while the defendant still appeals', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-06-04T13:34:00Z',
        ),
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      then = await givenWhenThen()
    })

    it('should read every event of the appeal case in the transaction', () => {
      expect(
        mockAppealEventLogRepositoryService.findAllForAppealCase,
      ).toHaveBeenCalledWith(appealCaseId, { transaction })
    })

    it('should record a prosecution APPEAL_WITHDRAWN event for that defendant', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          appealCaseId,
          eventType: AppealEventType.APPEAL_WITHDRAWN,
          userRole: UserRole.PROSECUTOR,
          userId: reviewerId,
          defendantId,
        }),
        { transaction },
      )
    })

    it('should leave the defendant own appeal - mirror and defender - alone', () => {
      expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })

    it('should leave the appeal case standing', () => {
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(then.result).toBe(appealCase)
    })
  })

  describe('the prosecution withdraws the last standing appeal', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      then = await givenWhenThen()
    })

    it('should withdraw the appeal case', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
    })

    it('should clear the appeal defender once no appeal remains for the defendant', () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        {
          appealDefenderName: null,
          appealDefenderNationalId: null,
          appealDefenderEmail: null,
          appealDefenderPhoneNumber: null,
          isAppealDefenderConfirmed: null,
        },
        { transaction },
      )
    })
  })

  // Defence withdrew first and kept the appointment for the standing
  // prosecution appeal; that appeal ending must clear it too.
  describe('the prosecution withdraws after the defence already withdrew', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-06-04T13:34:00Z',
        ),
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
        event(
          defendantId,
          AppealEventType.APPEAL_WITHDRAWN,
          UserRole.DEFENDER,
          '2026-06-06T09:00:00Z',
        ),
      ])

      then = await givenWhenThen()
    })

    it('should clear the appeal defender left from the defence withdrawal', () => {
      expect(then.error).toBeUndefined()
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        {
          appealDefenderName: null,
          appealDefenderNationalId: null,
          appealDefenderEmail: null,
          appealDefenderPhoneNumber: null,
          isAppealDefenderConfirmed: null,
        },
        { transaction },
      )
    })

    it('should not clear the defence-side verdict mirror or declaration files', () => {
      expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  describe('the prosecution message to the court of appeals', () => {
    const numberedAppealCase = {
      ...appealCase,
      appealCaseNumber: '100/2026',
    } as AppealCase

    const prosecutionMessage = {
      type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_PROSECUTION,
      user: reviewer,
      caseId,
      elementId: appealCaseId,
    }

    const prosecutionMessages = () =>
      (queueMessagesAfterCommit as jest.Mock).mock.calls.filter(
        ([message]) =>
          message.type === MessageType.DELIVERY_TO_COURT_OF_APPEALS_PROSECUTION,
      )

    const withdraw = async (
      lockedAppealCase: AppealCase,
      appealEventLogs: AppealEventLog[],
    ) => {
      ;(
        mockAppealCaseRepositoryService.findById as jest.Mock
      ).mockResolvedValue(lockedAppealCase)
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue(appealEventLogs)

      return givenWhenThen(lockedAppealCase)
    }

    const defenceAndProsecutionAppealed = [
      event(
        defendantId,
        AppealEventType.APPEALED,
        UserRole.DEFENDER,
        '2026-06-04T13:34:00Z',
      ),
      event(
        defendantId,
        AppealEventType.APPEALED,
        UserRole.PROSECUTOR,
        '2026-06-05T09:00:00Z',
      ),
    ]

    it('should tell the court of appeals once it has registered its number', async () => {
      const then = await withdraw(
        numberedAppealCase,
        defenceAndProsecutionAppealed,
      )

      expect(then.error).toBeUndefined()
      expect(prosecutionMessages()).toEqual([[prosecutionMessage]])
    })

    // The defendant's own appeal still stands, so what the court of appeals
    // is told about the defendant, their defender included, is unchanged.
    it('should not send the defendant while their own appeal stands', async () => {
      await withdraw(numberedAppealCase, defenceAndProsecutionAppealed)

      expect(queueMessagesAfterCommit).not.toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
        }),
      )
    })

    // Nothing is left standing for the defendant, which clears their appeal
    // defender, so the court of appeals is sent the defendant once.
    it('should send the defendant when the withdrawal leaves them no appeal', async () => {
      const then = await withdraw(numberedAppealCase, [
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      expect(then.error).toBeUndefined()
      expect(
        (queueMessagesAfterCommit as jest.Mock).mock.calls.filter(
          ([message]) =>
            message.type === MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
        ),
      ).toEqual([
        [
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
            user: reviewer,
            caseId,
            elementId: [appealCaseId, defendantId],
          },
        ],
      ])
    })

    // The court would otherwise go on holding that the prosecution appealed.
    it('should tell the court of appeals when the withdrawal ends the appeal', async () => {
      const then = await withdraw(numberedAppealCase, [
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      expect(then.error).toBeUndefined()
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
      expect(prosecutionMessages()).toEqual([[prosecutionMessage]])
    })

    it('should send nothing before the court of appeals has registered its number', async () => {
      const then = await withdraw(appealCase, defenceAndProsecutionAppealed)

      expect(then.error).toBeUndefined()
      expect(prosecutionMessages()).toEqual([])
    })
  })

  describe('withdrawals that are not allowed', () => {
    const expectRejected = async (
      anAppealCase?: AppealCase,
      user?: User,
      exception: typeof ForbiddenException = ForbiddenException,
    ) => {
      const then = await givenWhenThen(anAppealCase, user)

      expect(then.error).toBeInstanceOf(exception)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()

      return then
    }

    it('should reject withdrawing a defendant the prosecution did not appeal', async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-06-04T13:34:00Z',
        ),
        event(
          otherDefendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      await expectRejected()
    })

    it('should reject a prosecutor who is not the reviewer assigned to the case', async () => {
      await expectRejected(appealCase, {
        ...reviewer,
        id: uuid(),
      } as User)
    })

    // The guard's snapshot may predate a reassignment; the lock is taken as the
    // case assigned to this reviewer, so it fails instead.
    it('should reject a reviewer who was reassigned away before the lock', async () => {
      ;(
        mockCaseRepositoryService.lockByIdForUpdate as jest.Mock
      ).mockResolvedValue(false)

      await expectRejected()
    })

    // The guard's snapshot predates the transaction; what counts is the state
    // under the lock.
    it('should reject a withdrawal once the court of appeals has received the case', async () => {
      ;(
        mockAppealCaseRepositoryService.findById as jest.Mock
      ).mockResolvedValue({
        ...appealCase,
        appealState: AppealCaseState.RECEIVED,
      })

      await expectRejected()
      expect(mockCaseRepositoryService.lockByIdForUpdate).toHaveBeenCalledWith(
        caseId,
        transaction,
        { id: caseId, indictmentReviewerId: reviewerId },
      )
      expect(mockAppealCaseRepositoryService.findById).toHaveBeenCalledWith(
        appealCaseId,
        { transaction },
      )
    })

    // The office withdraws on the defence side, by a transition; a review
    // decision is the reviewer's alone. The defendant's own appeal stands, so
    // only the way in can refuse it.
    it('should reject the public prosecution office', async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.DEFENDER,
          '2026-06-04T13:34:00Z',
        ),
      ])

      const then = await expectRejected(appealCase, officeUser)

      expect(then.error.message).toBe(
        'Only the prosecution withdraws a verdict appeal by its review decision',
      )
    })

    it('should reject an appeal case that is not a verdict appeal', async () => {
      await expectRejected(
        { ...appealCase, appealType: AppealCaseType.RULING } as AppealCase,
        reviewer,
        BadRequestException,
      )
    })
  })

  // Withdrawing on the transition route would leave the review decision at
  // APPEAL with no appeal behind it. The roles rules already turn the
  // prosecution away; the service refuses too, whoever calls it.
  describe('the prosecution withdraws by a transition', () => {
    const dto: TransitionAppealCaseDto = {
      transition: AppealCaseTransition.WITHDRAW_APPEAL,
      defendantId,
    }

    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        event(
          defendantId,
          AppealEventType.APPEALED,
          UserRole.PROSECUTOR,
          '2026-06-05T09:00:00Z',
        ),
      ])

      then = {} as Then

      // Guards do not run in controller unit tests, so the transaction
      // CaseExistsForUpdateGuard would have opened is opened here.
      try {
        await runInRequestContext(async () => {
          await getOrCreateTransaction(mockSequelize)

          then.result = await appealCaseController.transition(
            caseId,
            appealCaseId,
            reviewer,
            theCase,
            appealCase,
            dto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }
    })

    it('should be refused, with nothing written', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockCaseRepositoryService.lockByIdForUpdate).not.toHaveBeenCalled()
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
    })
  })
})
