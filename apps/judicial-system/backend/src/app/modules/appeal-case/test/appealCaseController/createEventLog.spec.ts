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
  InstitutionType,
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
  user: User,
  dto?: CreateAppealEventLogDto,
  targetAppealCase?: AppealCase,
) => Promise<Then>

describe('AppealCaseController - Create event log', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const defenderNationalId = '0101302129'

  const appealCase = { id: appealCaseId, caseId } as AppealCase

  const prosecutor = {
    id: uuid(),
    role: UserRole.PROSECUTOR,
    nationalId: '0000000000',
    institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
  } as User

  const defender = {
    id: uuid(),
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
  } as User

  const publicProsecutor = {
    id: uuid(),
    role: UserRole.PROSECUTOR,
    nationalId: '0000000001',
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  const openStatementDeadline = new Date()
  openStatementDeadline.setDate(openStatementDeadline.getDate() + 14)
  const verdictAppealCase = {
    id: appealCaseId,
    caseId,
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.APPEALED,
    statementDeadlines: [{ id: uuid(), deadline: openStatementDeadline }],
    appealEventLogs: [],
  } as unknown as AppealCase

  const prosecutionStatementFile = {
    id: uuid(),
    category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
    state: CaseFileState.STORED_IN_RVG,
    isKeyAccessible: true,
  }

  const indictmentCase = (caseFiles: unknown[]) =>
    ({
      id: caseId,
      type: CaseType.INDICTMENT,
      appealProsecutorId: publicProsecutor.id,
      defendants: [{ id: defendantId }],
      caseFiles,
    } as unknown as Case)

  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockSequelize: Sequelize
  let transaction: Transaction
  let transactionContext: TransactionContext | undefined
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    jest.clearAllMocks()

    const { appealCaseController, appealEventLogRepositoryService, sequelize } =
      await createTestingAppealCaseModule()

    mockAppealEventLogRepositoryService = appealEventLogRepositoryService

    mockSequelize = sequelize
    transactionContext = undefined

    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    givenWhenThen = async (
      theCase,
      user,
      dto = { eventType: AppealEventType.APPEAL_STATEMENT_SENT },
      targetAppealCase = appealCase,
    ) => {
      const then = {} as Then

      // The route is guarded by CaseExistsForUpdateGuard, so the request
      // transaction is already open - and holding a lock on this case row -
      // by the time the handler runs. Guards do not execute in controller
      // unit tests, so the request context and that transaction are set up
      // here instead.
      try {
        await runInRequestContext(async () => {
          transactionContext = getTransactionContext()

          await getOrCreateTransaction(mockSequelize)

          then.result = await appealCaseController.createEventLog(
            caseId,
            appealCaseId,
            user,
            theCase,
            targetAppealCase,
            dto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('prosecution user sends an appeal statement', () => {
    const theCase = { id: caseId, type: CaseType.CUSTODY } as Case
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase, prosecutor)
    })

    it('should record the appeal event log in the transaction the guard opened, without opening another', () => {
      // Once, by the stand-in for CaseExistsForUpdateGuard above. A second
      // call would be the handler opening a transaction of its own, which
      // would block on the guard's row lock and deadlock the request.
      expect(mockSequelize.transaction).toHaveBeenCalledTimes(1)
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.PROSECUTOR,
          userId: prosecutor.id,
          nationalId: prosecutor.nationalId,
          userName: prosecutor.name,
          userTitle: prosecutor.title,
          institutionName: prosecutor.institution?.name,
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

    beforeEach(async () => {
      await givenWhenThen(theCase, defender)
    })

    it('should tie the event log to the represented defendant', () => {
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

  describe('unconfirmed defender sends an appeal statement on an indictment case', () => {
    const theCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      defendants: [
        {
          id: defendantId,
          isDefenderChoiceConfirmed: false,
          defenderNationalId,
        },
      ],
    } as unknown as Case

    beforeEach(async () => {
      await givenWhenThen(theCase, defender)
    })

    it('should not tie the event log to any defendant', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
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
  describe('public prosecution prosecutor sends the verdict-appeal statement', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        publicProsecutor,
        undefined,
        verdictAppealCase,
      )
    })

    it('should record one case-level statement row with no party', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        {
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_STATEMENT_SENT,
          userRole: UserRole.PROSECUTOR,
          userId: publicProsecutor.id,
          nationalId: publicProsecutor.nationalId,
          userName: publicProsecutor.name,
          userTitle: publicProsecutor.title,
          institutionName: publicProsecutor.institution?.name,
        },
        { transaction },
      )
      expect(then.result).toBe(verdictAppealCase)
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
  })

  describe('public prosecution prosecutor names a party on the verdict-appeal statement', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        publicProsecutor,
        { eventType: AppealEventType.APPEAL_STATEMENT_SENT, defendantId },
        verdictAppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error.message).toBe(
        'Prosecution verdict appeal statement events must not name a defendant or civil claimant',
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('district prosecutor sends a verdict-appeal statement', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        prosecutor,
        undefined,
        verdictAppealCase,
      )
    })

    it('should forbid the request', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('public prosecution prosecutor who is not on the case sends the verdict-appeal statement', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        { ...publicProsecutor, id: uuid() } as User,
        undefined,
        verdictAppealCase,
      )
    })

    it('should forbid the request', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('case reviewer who is not the appeal prosecutor sends the verdict-appeal statement', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        {
          ...indictmentCase([prosecutionStatementFile]),
          indictmentReviewerId: publicProsecutor.id,
          appealProsecutorId: uuid(),
        } as Case,
        publicProsecutor,
        undefined,
        verdictAppealCase,
      )
    })

    it('should forbid the request', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('public prosecution prosecutor sends the verdict-appeal statement without a prosecution deadline', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        publicProsecutor,
        undefined,
        {
          ...verdictAppealCase,
          statementDeadlines: [
            { id: uuid(), defendantId, deadline: openStatementDeadline },
          ],
        } as unknown as AppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error.message).toBe(
        `No statement deadline for the party on appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('public prosecution prosecutor sends the verdict-appeal statement a second time', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        publicProsecutor,
        undefined,
        {
          ...verdictAppealCase,
          appealEventLogs: [
            {
              id: uuid(),
              eventType: AppealEventType.APPEAL_STATEMENT_SENT,
              userRole: UserRole.PROSECUTOR,
              created: new Date(),
            },
          ],
        } as unknown as AppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error.message).toBe(
        `The party has already filed its statement in appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('public prosecution prosecutor sends the verdict-appeal statement on a completed appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        indictmentCase([prosecutionStatementFile]),
        publicProsecutor,
        undefined,
        {
          ...verdictAppealCase,
          appealState: AppealCaseState.COMPLETED,
        } as unknown as AppealCase,
      )
    })

    it('should reject the request', () => {
      expect(then.error.message).toBe(
        `Cannot record a statement for completed or withdrawn appeal case ${appealCaseId} of case ${caseId}`,
      )
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe.each([
    ['without any statement file', []],
    [
      'with only a defence statement file',
      [
        {
          ...prosecutionStatementFile,
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
        },
      ],
    ],
    [
      'with a prosecution statement file tied to a defendant',
      [{ ...prosecutionStatementFile, defendantId }],
    ],
  ])(
    'public prosecution prosecutor sends the verdict-appeal statement %s',
    (_, caseFiles) => {
      let then: Then

      beforeEach(async () => {
        then = await givenWhenThen(
          indictmentCase(caseFiles),
          publicProsecutor,
          undefined,
          verdictAppealCase,
        )
      })

      it('should reject the request', () => {
        expect(then.error.message).toBe(
          `No verdict appeal statement file for the party on appeal case ${appealCaseId} of case ${caseId}`,
        )
        expect(
          mockAppealEventLogRepositoryService.create,
        ).not.toHaveBeenCalled()
      })
    },
  )
})
