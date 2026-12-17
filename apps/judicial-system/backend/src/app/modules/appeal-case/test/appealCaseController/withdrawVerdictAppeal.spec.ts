import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { BadRequestException, ForbiddenException } from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseTransition,
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
  CaseState,
  CaseType,
  InstitutionType,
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

type GivenWhenThen = (dto: TransitionAppealCaseDto) => Promise<Then>

// The public prosecution office withdraws a verdict appeal on the defendant's
// behalf, as it registers one - for an appeal that arrived outside the system.
describe('AppealCaseController - Withdraw verdict appeal', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const otherDefendantId = uuid()
  const verdictId = uuid()
  const declarationFile = {
    id: uuid(),
    defendantId,
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
  } as CaseFile
  const declarationCaseFile = {
    id: uuid(),
    defendantId,
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
  } as CaseFile
  const otherDefendantDeclarationFile = {
    id: uuid(),
    defendantId: otherDefendantId,
    category: CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
  } as CaseFile

  const publicProsecutorStaff = {
    id: uuid(),
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    nationalId: '3333333333',
    name: 'Skrifstofa Ríkissaksóknara',
    title: 'skrifstofa',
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

  // The office is not the defender of either defendant.
  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    state: CaseState.COMPLETED,
    caseFiles: [
      declarationFile,
      declarationCaseFile,
      otherDefendantDeclarationFile,
    ],
    defendants: [
      {
        id: defendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId: '1111111111',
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

  const dto: TransitionAppealCaseDto = {
    transition: AppealCaseTransition.WITHDRAW_APPEAL,
    defendantId,
  }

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
      appealCaseController,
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

    // The repository mocks are shared between tests and keep what a test
    // tells them to return, so the appeal case read under the lock is set
    // back to the unnumbered one before each.
    const mockFindById = mockAppealCaseRepositoryService.findById as jest.Mock
    mockFindById.mockResolvedValue(appealCase)

    givenWhenThen = async (transitionDto) => {
      const then = {} as Then

      // The route is guarded by CaseExistsForUpdateGuard, so the request
      // transaction is already open - and holding a lock on this case row -
      // by the time the handler runs. Guards do not execute in controller
      // unit tests, so the request context and that transaction are set up
      // here instead.
      try {
        await runInRequestContext(async () => {
          await getOrCreateTransaction(mockSequelize)

          then.result = await appealCaseController.transition(
            caseId,
            appealCaseId,
            publicProsecutorStaff,
            theCase,
            appealCase,
            transitionDto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('the office withdraws for one of two appellants', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        appealedEvent(defendantId, '2026-06-04T13:34:00Z'),
        appealedEvent(otherDefendantId, '2026-06-05T09:00:00Z'),
      ])

      then = await givenWhenThen(dto)
    })

    // Once, by the stand-in for CaseExistsForUpdateGuard above. A second
    // call would be the handler opening a transaction of its own, which
    // would block on the guard's row lock and deadlock the request.
    it('should work in the transaction the guard opened, without opening another', () => {
      expect(mockSequelize.transaction).toHaveBeenCalledTimes(1)
    })

    it('should record an APPEAL_WITHDRAWN event for that defendant, by the office', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          appealCaseId,
          eventType: AppealEventType.APPEAL_WITHDRAWN,
          defendantId,
          userRole: UserRole.PUBLIC_PROSECUTOR_STAFF,
          userId: publicProsecutorStaff.id,
        }),
        { transaction },
      )
    })

    it('should clear the appeal date mirrored onto the verdict', () => {
      expect(mockVerdictRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        verdictId,
        { appealDate: null },
        { transaction },
      )
    })

    // The appeal defender belongs to the appeal that was just withdrawn.
    it('should clear the appeal defender recorded on the defendant', () => {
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

    it('should soft-delete that defendant appeal declaration files only', () => {
      expect(mockFileService.deleteCaseFile).toHaveBeenCalledTimes(2)
      expect(mockFileService.deleteCaseFile).toHaveBeenCalledWith(
        theCase,
        declarationFile,
        transaction,
      )
      expect(mockFileService.deleteCaseFile).toHaveBeenCalledWith(
        theCase,
        declarationCaseFile,
        transaction,
      )
      expect(mockFileService.deleteCaseFile).not.toHaveBeenCalledWith(
        theCase,
        otherDefendantDeclarationFile,
        transaction,
      )
    })

    // The verdict appeal stands as long as anyone is still appealing it, so
    // neither the appeal case nor the notification moves.
    it('should leave the appeal case standing for the other appellant', () => {
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
      expect(then.result).toBe(appealCase)
    })
  })

  describe('the office withdraws for the last appellant', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([appealedEvent(defendantId, '2026-06-04T13:34:00Z')])

      then = await givenWhenThen(dto)
    })

    it('should withdraw the appeal case', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
    })

    it('should soft-delete that defendant appeal declaration files', () => {
      expect(mockFileService.deleteCaseFile).toHaveBeenCalledTimes(2)
    })

    it('should notify that the appeal was withdrawn', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          caseId,
          elementId: appealCaseId,
          body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
        }),
      )
    })

    // The court of appeals has no case number yet, so it learns who appeals
    // with the number.
    it('should not send the defendant to the court of appeals', () => {
      expect(queueMessagesAfterCommit).not.toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
        }),
      )
    })
  })

  const numberedAppealCase = {
    ...appealCase,
    appealCaseNumber: '100/2026',
  } as AppealCase

  const prosecutionAppealedEvent = (id: string, created: string) =>
    ({
      defendantId: id,
      eventType: AppealEventType.APPEALED,
      userRole: UserRole.PROSECUTOR,
      created: new Date(created),
    } as AppealEventLog)

  const defendantDeliveries = () =>
    (queueMessagesAfterCommit as jest.Mock).mock.calls.filter(
      ([message]) =>
        message.type === MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
    )

  // The court would otherwise go on holding that the defendant appealed.
  describe('the office withdraws for the last appellant of an appeal the court of appeals has numbered', () => {
    let then: Then

    beforeEach(async () => {
      const mockFindById = mockAppealCaseRepositoryService.findById as jest.Mock
      mockFindById.mockResolvedValue(numberedAppealCase)
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([appealedEvent(defendantId, '2026-06-04T13:34:00Z')])

      then = await givenWhenThen(dto)
    })

    it('should withdraw the appeal case', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        expect.objectContaining({ appealState: AppealCaseState.WITHDRAWN }),
        { transaction },
      )
    })

    // Withdrawing the defendant's appeal and leaving them with none are one
    // change.
    it('should send the defendant to the court of appeals once', () => {
      expect(defendantDeliveries()).toEqual([
        [
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
            user: publicProsecutorStaff,
            caseId,
            elementId: [appealCaseId, defendantId],
          },
        ],
      ])
    })
  })

  // The prosecution may appeal the same defendant's verdict; that appeal is the
  // other side's and keeps the case standing when the defendant's is withdrawn.
  describe('the office withdraws the last defence appeal while the prosecution still appeals', () => {
    let then: Then

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        appealedEvent(defendantId, '2026-06-04T13:34:00Z'),
        prosecutionAppealedEvent(defendantId, '2026-06-05T09:00:00Z'),
      ])

      then = await givenWhenThen(dto)
    })

    it('should withdraw the defendant appeal but leave the appeal case standing', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: AppealEventType.APPEAL_WITHDRAWN,
          defendantId,
        }),
        { transaction },
      )
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
    })

    // The prosecution appeal against this defendant still needs a confirmed
    // appeal advocate on the row.
    it('should keep the appeal defender while the prosecution appeal stands', () => {
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  // Only the prosecution's own appeal or withdrawal changes what the court of
  // appeals is told about the prosecution, while the defendant is told again.
  describe('the office withdraws a defence appeal the court of appeals has numbered, while the prosecution still appeals', () => {
    beforeEach(async () => {
      const mockFindById = mockAppealCaseRepositoryService.findById as jest.Mock
      mockFindById.mockResolvedValue(numberedAppealCase)
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        appealedEvent(defendantId, '2026-06-04T13:34:00Z'),
        prosecutionAppealedEvent(defendantId, '2026-06-05T09:00:00Z'),
      ])

      await givenWhenThen(dto)
    })

    it('should not send the prosecution to the court of appeals', () => {
      expect(queueMessagesAfterCommit).not.toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_PROSECUTION,
        }),
      )
    })

    it('should send the defendant to the court of appeals once', () => {
      expect(defendantDeliveries()).toHaveLength(1)
    })
  })

  // A defendant may appeal again while the deadline runs, so a withdrawal
  // followed by a fresh appeal leaves them standing.
  it('should allow a withdrawal after the defendant appealed again', async () => {
    ;(
      mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
    ).mockResolvedValue([
      appealedEvent(defendantId, '2026-06-04T13:34:00Z'),
      {
        defendantId,
        eventType: AppealEventType.APPEAL_WITHDRAWN,
        created: new Date('2026-06-05T09:00:00Z'),
      } as AppealEventLog,
      appealedEvent(defendantId, '2026-06-06T09:00:00Z'),
    ])

    const then = await givenWhenThen(dto)

    expect(then.error).toBeUndefined()
    expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: AppealEventType.APPEAL_WITHDRAWN,
        defendantId,
      }),
      { transaction },
    )
  })

  describe('withdrawals that are not allowed', () => {
    it('should reject a withdrawal for a defendant with no standing appeal', async () => {
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        appealedEvent(otherDefendantId, '2026-06-05T09:00:00Z'),
      ])

      const then = await givenWhenThen(dto)

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
      expect(mockFileService.deleteCaseFile).not.toHaveBeenCalled()
    })

    it('should reject a withdrawal that names no defendant', async () => {
      const then = await givenWhenThen({
        transition: AppealCaseTransition.WITHDRAW_APPEAL,
      })

      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(mockFileService.deleteCaseFile).not.toHaveBeenCalled()
    })
  })

  // Nobody outside the court of appeals can tell that it has confirmed the
  // appeal, so the withdrawal is still on offer to them. The refusal is the
  // same whether the appeal is confirmed or completed.
  describe.each([
    [
      'one of two appellants',
      [defendantId, otherDefendantId],
      AppealCaseState.READY_TO_COMPLETE,
    ],
    ['the only appellant', [defendantId], AppealCaseState.READY_TO_COMPLETE],
    [
      'one of two appellants',
      [defendantId, otherDefendantId],
      AppealCaseState.COMPLETED,
    ],
    ['the only appellant', [defendantId], AppealCaseState.COMPLETED],
  ])(
    'the office withdraws for %s after the court concluded the appeal (%#)',
    (_, appellants, appealState) => {
      let then: Then

      beforeEach(async () => {
        ;(
          mockAppealCaseRepositoryService.findById as jest.Mock
        ).mockResolvedValue({
          ...appealCase,
          appealState,
        })
        ;(
          mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
        ).mockResolvedValue(
          appellants.map((id) => appealedEvent(id, '2026-06-04T13:34:00Z')),
        )

        then = await givenWhenThen(dto)
      })

      it('should refuse without saying that the appeal is concluded', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(then.error.message).toBe(
          'The verdict appeal cannot be withdrawn',
        )
      })

      it('should read the state of the appeal under the lock', () => {
        expect(mockAppealCaseRepositoryService.findById).toHaveBeenCalledWith(
          appealCaseId,
          { transaction },
        )
      })

      it('should change nothing', () => {
        expect(
          mockAppealEventLogRepositoryService.create,
        ).not.toHaveBeenCalled()
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
        expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
        expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
        expect(mockFileService.deleteCaseFile).not.toHaveBeenCalled()
      })
    },
  )
})
