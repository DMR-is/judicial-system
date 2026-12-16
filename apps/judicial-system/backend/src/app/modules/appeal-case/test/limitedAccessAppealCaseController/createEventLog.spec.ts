import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { ForbiddenException } from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
  CaseFileState,
  CaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealCaseModule } from '../createTestingAppealCaseModule'

import {
  getOrCreateTransaction,
  getTransactionContext,
  queueMessagesAfterCommit,
  TransactionContext,
} from '../../../../middleware'
import { runInRequestContext } from '../../../../test'
import {
  AppealCase,
  AppealEventLogRepositoryService,
  Case,
} from '../../../repository'
import { CreateAppealEventLogDto } from '../../dto/createAppealEventLog.dto'

jest.mock('../../../../middleware/queueMessagesAfterCommit')

interface Then {
  result: AppealCase
  error: Error
}

type GivenWhenThen = (
  theCase: Case,
  dto?: CreateAppealEventLogDto,
  targetAppealCase?: AppealCase,
) => Promise<Then>

describe('LimitedAccessAppealCaseController - Create event log', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const defenderNationalId = '0101302129'

  const appealCase = {
    id: appealCaseId,
    caseId,
    appealType: AppealCaseType.RULING,
  } as AppealCase
  const openStatementDeadline = new Date()
  openStatementDeadline.setDate(openStatementDeadline.getDate() + 14)
  const verdictAppealCase = {
    id: appealCaseId,
    caseId,
    appealType: AppealCaseType.VERDICT,
    statementDeadlines: [
      {
        id: uuid(),
        defendantId,
        deadline: openStatementDeadline,
      },
    ],
  } as AppealCase

  const defender = {
    id: uuid(),
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
  } as User

  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockSequelize: Sequelize
  let transaction: Transaction
  let transactionContext: TransactionContext | undefined
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    jest.clearAllMocks()

    const {
      limitedAccessAppealCaseController,
      appealEventLogRepositoryService,
      sequelize,
    } = await createTestingAppealCaseModule()

    mockAppealEventLogRepositoryService = appealEventLogRepositoryService

    mockSequelize = sequelize
    transactionContext = undefined

    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    givenWhenThen = async (theCase, dto, targetAppealCase = appealCase) => {
      const then = {} as Then

      const body: CreateAppealEventLogDto = dto ?? {
        eventType: AppealEventType.APPEAL_STATEMENT_SENT,
      }

      // The route is guarded by LimitedAccessCaseExistsForUpdateGuard, so the
      // request transaction is already open - and holding a lock on this case
      // row - by the time the handler runs. Guards do not execute in
      // controller unit tests, so the request context and that transaction
      // are set up here instead.
      try {
        await runInRequestContext(async () => {
          transactionContext = getTransactionContext()

          await getOrCreateTransaction(mockSequelize)

          then.result = await limitedAccessAppealCaseController.createEventLog(
            caseId,
            appealCaseId,
            defender,
            theCase,
            targetAppealCase,
            body,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('confirmed defender sends an appeal statement on an indictment case', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isDefenderChoiceConfirmed: true,
          defenderNationalId,
        },
      ],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase)
    })

    it('should tie the event log to the represented defendant, in the transaction the guard opened, without opening another', () => {
      // Once, by the stand-in for LimitedAccessCaseExistsForUpdateGuard above.
      // A second call would be the handler opening a transaction of its own,
      // which would block on the guard's row lock and deadlock the request.
      expect(mockSequelize.transaction).toHaveBeenCalledTimes(1)
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.DEFENDER,
          defendantId,
          nationalId: defender.nationalId,
          userName: defender.name,
          userTitle: defender.title,
          institutionName: defender.institution?.name,
        },
        { transaction },
      )
    })

    it('should queue the appeal statement notification', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          caseId,
          body: { type: AppealCaseNotificationType.APPEAL_STATEMENT },
        }),
      )
    })

    it('should return the appeal case', () => {
      expect(then.result).toBe(appealCase)
    })

    // An event log announces nothing, so nothing waits for the commit.
    it('should register nothing to run after the commit', () => {
      expect(transactionContext?.afterCommit).toHaveLength(0)
    })
  })

  describe('appeal-confirmed defender sends a verdict-appeal statement for one of several parties', () => {
    const otherDefendantId = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
        {
          id: otherDefendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
      caseFiles: [
        {
          id: uuid(),
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId,
        },
      ],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        verdictAppealCase,
      )
    })

    it('should tie the event log only to the named defendant', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.DEFENDER,
          defendantId,
          nationalId: defender.nationalId,
          userName: defender.name,
          userTitle: defender.title,
          institutionName: defender.institution?.name,
        },
        { transaction },
      )
      expect(then.error).toBeUndefined()
    })
  })

  // A filed statement goes to the court of appeals robot, one email per file,
  // once the court has registered its case number.
  describe('delivery of a filed verdict appeal statement to the court of appeals', () => {
    const otherDefendantId = uuid()
    const statementFileId = uuid()
    const statementCaseFileId = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
        { id: otherDefendantId },
      ],
      caseFiles: [
        {
          id: statementFileId,
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId,
        },
        {
          id: statementCaseFileId,
          category:
            CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId,
        },
        // Another party's statement, and the prosecution's.
        {
          id: uuid(),
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId: otherDefendantId,
        },
        {
          id: uuid(),
          category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
        },
        // A file of the defendant's that is not part of the statement.
        {
          id: uuid(),
          category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId,
        },
      ],
    } as unknown as Case
    const dto = {
      eventType: AppealEventType.APPEAL_STATEMENT_SENT,
      defendantId,
    }

    it("should queue the filing party's statement files when the appeal has a case number", async () => {
      await givenWhenThen(theCase, dto, {
        ...verdictAppealCase,
        appealCaseNumber: '100/2026',
      } as AppealCase)

      expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
        [
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
            user: defender,
            caseId,
            elementId: [appealCaseId, statementFileId],
          },
        ],
        [
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
            user: defender,
            caseId,
            elementId: [appealCaseId, statementCaseFileId],
          },
        ],
        [
          expect.objectContaining({
            type: MessageType.APPEAL_CASE_NOTIFICATION,
            body: { type: AppealCaseNotificationType.APPEAL_STATEMENT },
          }),
        ],
      ])
    })

    it('should queue no delivery before the appeal has a case number', async () => {
      await givenWhenThen(theCase, dto, verdictAppealCase)

      expect(queueMessagesAfterCommit).toHaveBeenCalledTimes(1)
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
        }),
      )
    })

    // A kæra statement is delivered when it is uploaded, as before.
    it('should queue no delivery for a statement in a ruling appeal', async () => {
      await givenWhenThen(
        {
          ...theCase,
          defendants: [
            {
              id: defendantId,
              isDefenderChoiceConfirmed: true,
              defenderNationalId,
            },
          ],
        } as unknown as Case,
        undefined,
        { ...appealCase, appealCaseNumber: '100/2026' } as AppealCase,
      )

      expect(queueMessagesAfterCommit).toHaveBeenCalledTimes(1)
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
        }),
      )
    })
  })

  describe('appeal-confirmed defender sends a verdict-appeal statement without a statement file', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
      caseFiles: [],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        verdictAppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        `No verdict appeal statement file for the party on appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('verdict appeal statement without a party id', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        { eventType: AppealEventType.APPEAL_STATEMENT_SENT },
        verdictAppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        'Verdict appeal statement events require defendantId or civilClaimantId',
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('district-only confirmed defender sends a verdict-appeal statement', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isDefenderChoiceConfirmed: true,
          defenderNationalId: defenderNationalId,
        },
      ],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        verdictAppealCase,
      )
    })

    it('should forbid the request', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        `Current user is not a confirmed appeal defender of defendant ${defendantId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('appeal-confirmed defender sends a statement after the deadline', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
      caseFiles: [
        {
          id: uuid(),
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          state: CaseFileState.STORED_IN_RVG,
          isKeyAccessible: true,
          defendantId,
        },
      ],
    } as unknown as Case
    const expiredDeadline = new Date()
    expiredDeadline.setDate(expiredDeadline.getDate() - 2)
    const expiredAppealCase = {
      ...verdictAppealCase,
      statementDeadlines: [
        {
          id: uuid(),
          defendantId,
          deadline: expiredDeadline,
        },
      ],
    } as AppealCase
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        expiredAppealCase,
      )
    })

    it('should allow the request', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.DEFENDER,
          defendantId,
          nationalId: defender.nationalId,
          userName: defender.name,
          userTitle: defender.title,
          institutionName: defender.institution?.name,
        },
        { transaction },
      )
    })
  })

  describe('appeal-confirmed defender sends a statement on a completed verdict appeal', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
    } as unknown as Case
    const completedAppealCase = {
      ...verdictAppealCase,
      appealState: AppealCaseState.COMPLETED,
    } as AppealCase
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        completedAppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        `Cannot record a statement for completed or withdrawn appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('appeal-confirmed defender sends a verdict-appeal statement already filed', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: defenderNationalId,
        },
      ],
    } as unknown as Case
    const alreadyFiledAppealCase = {
      ...verdictAppealCase,
      appealEventLogs: [
        {
          id: uuid(),
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
      ],
    } as AppealCase
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        theCase,
        {
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          defendantId,
        },
        alreadyFiledAppealCase,
      )
    })

    it('should reject a duplicate filing', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        `The party has already filed its statement in appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('defender sends an appeal statement on a non-indictment case', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      defendants: [
        { id: uuid(), defenderNationalId: '2222222222' },
        { id: defendantId, defenderNationalId },
      ],
    } as unknown as Case

    beforeEach(async () => {
      await givenWhenThen(theCase)
    })

    it("should record the statement for the defender's own defendant only", () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          defendantId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.DEFENDER,
          nationalId: defender.nationalId,
          userName: defender.name,
          userTitle: defender.title,
          institutionName: defender.institution?.name,
        },
        { transaction },
      )
    })
  })

  describe('defence user who defends no defendant sends an appeal statement on a non-indictment case', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      defendants: [{ id: defendantId, defenderNationalId: '2222222222' }],
      victims: [{ id: uuid(), lawyerNationalId: defenderNationalId }],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase)
    })

    it('should refuse the event and notify no one', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
    })
  })

  describe('ruling-appeal statement with a party id', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isDefenderChoiceConfirmed: true,
          defenderNationalId: defenderNationalId,
        },
      ],
    } as unknown as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase, {
        eventType: AppealEventType.APPEAL_STATEMENT_SENT,
        defendantId,
      })
    })

    it('should reject party scoping outside verdict statement filing', () => {
      expect(then.error).toBeDefined()
      expect(then.error.message).toBe(
        'defendantId and civilClaimantId are only allowed for verdict appeal statement events',
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })
})
