import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { ForbiddenException } from '@nestjs/common'

import {
  AppealCaseState,
  AppealCaseTransition,
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
  CaseState,
  CaseType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealCaseModule } from '../createTestingAppealCaseModule'

import {
  getOrCreateTransaction,
  queueMessagesAfterCommit,
} from '../../../../middleware'
import { runInRequestContext } from '../../../../test'
import { FileService } from '../../../file'
import {
  AppealCase,
  AppealCaseRepositoryService,
  AppealEventLog,
  AppealEventLogRepositoryService,
  Case,
  CaseFile,
  CaseRepositoryService,
  DefendantRepositoryService,
  VerdictRepositoryService,
} from '../../../repository'
import { TransitionAppealCaseDto } from '../../dto/transitionAppealCase.dto'

jest.mock('../../../../middleware/queueMessagesAfterCommit')

interface Then {
  result: AppealCase
  error: Error
}

type GivenWhenThen = (
  theCase: Case,
  appealCase: AppealCase,
  dto: TransitionAppealCaseDto,
) => Promise<Then>

describe('LimitedAccessAppealCaseController - Withdraw verdict appeal', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const otherDefendantId = uuid()
  const verdictId = uuid()
  const defenderNationalId = '1111111111'
  const declarationFile = {
    id: uuid(),
    defendantId,
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
  } as CaseFile
  const otherDefendantDeclarationFile = {
    id: uuid(),
    defendantId: otherDefendantId,
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
  } as CaseFile

  const defender = {
    id: uuid(),
    role: UserRole.DEFENDER,
    nationalId: defenderNationalId,
    name: 'Lára Lögmann',
    title: 'lögmaður',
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
    caseFiles: [declarationFile, otherDefendantDeclarationFile],
    defendants: [
      {
        id: defendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId,
        verdicts: [{ id: verdictId }],
      },
      {
        id: otherDefendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId: '2222222222',
        verdicts: [{ id: uuid() }],
      },
    ],
  } as unknown as Case

  const appealedEvent = (id: string, created: string) =>
    ({
      defendantId: id,
      eventType: AppealEventType.APPEALED,
      created: new Date(created),
    } as AppealEventLog)

  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockCaseRepositoryService: CaseRepositoryService
  let mockDefendantRepositoryService: DefendantRepositoryService
  let mockVerdictRepositoryService: VerdictRepositoryService
  let mockFileService: FileService
  let mockSequelize: Sequelize
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    jest.clearAllMocks()

    const {
      limitedAccessAppealCaseController,
      appealCaseRepositoryService,
      appealEventLogRepositoryService,
      caseRepositoryService,
      defendantRepositoryService,
      verdictRepositoryService,
      fileService,
      sequelize,
    } = await createTestingAppealCaseModule()

    mockAppealCaseRepositoryService = appealCaseRepositoryService
    mockAppealEventLogRepositoryService = appealEventLogRepositoryService
    mockCaseRepositoryService = caseRepositoryService
    mockDefendantRepositoryService = defendantRepositoryService
    mockVerdictRepositoryService = verdictRepositoryService
    mockFileService = fileService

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

    givenWhenThen = async (aCase, anAppealCase, transitionDto) => {
      const then = {} as Then

      // The route is guarded by LimitedAccessCaseExistsForUpdateGuard, so the
      // request transaction is already open - and holding a lock on this case
      // row - by the time the handler runs. Guards do not execute in
      // controller unit tests, so the request context and that transaction
      // are set up here instead.
      try {
        await runInRequestContext(async () => {
          await getOrCreateTransaction(mockSequelize)

          then.result = await limitedAccessAppealCaseController.transition(
            caseId,
            appealCaseId,
            defender,
            aCase,
            anAppealCase,
            transitionDto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  // The appeal is the public prosecution office's to withdraw. A defender asks
  // for it on the event log route (requestVerdictAppealWithdrawal.spec.ts); the
  // transition is refused whoever the defender represents. The role rule turns
  // the request away before the handler - this is the service holding the same
  // line behind it.
  describe.each([
    ['their own standing appeal', defendantId],
    ['the appeal of a defendant they do not represent', otherDefendantId],
  ])('a defender withdraws %s', (_description, withdrawnDefendantId) => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        appealedEvent(defendantId, '2026-06-04T13:34:00Z'),
        appealedEvent(otherDefendantId, '2026-06-05T09:00:00Z'),
      ])

      then = await givenWhenThen(theCase, appealCase, {
        transition: AppealCaseTransition.WITHDRAW_APPEAL,
        defendantId: withdrawnDefendantId,
      })
    })

    it('should be refused', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
    })

    it('should leave the appeal as it was', () => {
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
      expect(mockFileService.deleteCaseFile).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
    })
  })
})
