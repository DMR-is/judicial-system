import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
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
  CaseRepositoryService,
  DefendantRepositoryService,
  VerdictRepositoryService,
} from '../../../repository'
import { CreateAppealEventLogDto } from '../../dto/createAppealEventLog.dto'

jest.mock('../../../../middleware/queueMessagesAfterCommit')

interface Then {
  result: AppealCase
  error: Error
}

type GivenWhenThen = (
  theCase: Case,
  appealCase: AppealCase,
  dto: CreateAppealEventLogDto,
  user?: User,
) => Promise<Then>

describe('LimitedAccessAppealCaseController - Request verdict appeal withdrawal', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const otherDefendantId = uuid()
  const appealDefendantId = uuid()
  const defenderNationalId = '1111111111'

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
    defendants: [
      {
        id: defendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId,
        verdicts: [{ id: uuid() }],
      },
      {
        id: otherDefendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId: '2222222222',
        verdicts: [{ id: uuid() }],
      },
      // Defended by someone else in the district court; this defender is the
      // one the court of appeals confirmed for the appeal.
      {
        id: appealDefendantId,
        isDefenderChoiceConfirmed: true,
        defenderNationalId: '3333333333',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: defenderNationalId,
        verdicts: [{ id: uuid() }],
      },
    ],
  } as unknown as Case

  const dto: CreateAppealEventLogDto = {
    eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
    defendantId,
  }

  const event = (
    eventType: AppealEventType,
    id: string,
    created: string,
    userRole = UserRole.DEFENDER,
  ) =>
    ({
      defendantId: id,
      eventType,
      userRole,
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

  const givenEvents = (events: AppealEventLog[]) => {
    const mockFindAllForAppealCase =
      mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
    mockFindAllForAppealCase.mockResolvedValue(events)
  }

  const expectNothingRecorded = () => {
    expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
  }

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

    const mockLockByIdForUpdate =
      mockCaseRepositoryService.lockByIdForUpdate as jest.Mock
    mockLockByIdForUpdate.mockResolvedValue(true)

    const mockFindById = mockAppealCaseRepositoryService.findById as jest.Mock
    mockFindById.mockResolvedValue(appealCase)

    givenEvents([
      event(AppealEventType.APPEALED, defendantId, '2026-06-04T13:34:00Z'),
    ])

    givenWhenThen = async (aCase, anAppealCase, eventLogDto, user) => {
      const then = {} as Then

      // The route is guarded by LimitedAccessCaseExistsForUpdateGuard, so the
      // request transaction is already open by the time the handler runs.
      // Guards do not execute in controller unit tests, so the request context
      // and that transaction are set up here instead.
      try {
        await runInRequestContext(async () => {
          await getOrCreateTransaction(mockSequelize)

          then.result = await limitedAccessAppealCaseController.createEventLog(
            caseId,
            appealCaseId,
            user ?? defender,
            aCase,
            anAppealCase,
            eventLogDto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('the confirmed defender asks for a standing appeal to be withdrawn', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(theCase, appealCase, dto)
    })

    it('should record the request for that defendant, by the defender', () => {
      expect(then.error).toBeUndefined()
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
          defendantId,
          userRole: UserRole.DEFENDER,
          nationalId: defenderNationalId,
          userName: defender.name,
        }),
        { transaction },
      )
    })

    it('should tell the public prosecution office, and no one else', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledTimes(1)
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith({
        type: MessageType.APPEAL_CASE_NOTIFICATION,
        user: defender,
        caseId,
        elementId: appealCaseId,
        body: {
          type: AppealCaseNotificationType.VERDICT_APPEAL_WITHDRAWAL_REQUESTED,
        },
      })
    })

    // Asking is not withdrawing: the appeal stands until the office acts.
    it('should leave the appeal standing', () => {
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(mockVerdictRepositoryService.update).not.toHaveBeenCalled()
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
      expect(mockFileService.deleteCaseFile).not.toHaveBeenCalled()
      expect(then.result).toBe(appealCase)
    })

    it('should read the appeal under the lock on the case', () => {
      expect(mockCaseRepositoryService.lockByIdForUpdate).toHaveBeenCalledWith(
        caseId,
        transaction,
      )
      expect(mockAppealCaseRepositoryService.findById).toHaveBeenCalledWith(
        appealCaseId,
        { transaction },
      )
      expect(
        mockAppealEventLogRepositoryService.findAllForAppealCase,
      ).toHaveBeenCalledWith(appealCaseId, { transaction })
    })
  })

  it('should take the request of the defender the court of appeals confirmed', async () => {
    givenEvents([
      event(
        AppealEventType.APPEALED,
        appealDefendantId,
        '2026-06-04T13:34:00Z',
      ),
    ])

    const then = await givenWhenThen(theCase, appealCase, {
      eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
      defendantId: appealDefendantId,
    })

    expect(then.error).toBeUndefined()
    expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
        defendantId: appealDefendantId,
      }),
      { transaction },
    )
  })

  // The office registers an appeal that reached it on a letter. It is the
  // defendant's appeal all the same.
  it('should take a request on an appeal the office registered', async () => {
    givenEvents([
      event(
        AppealEventType.APPEALED,
        defendantId,
        '2026-06-04T13:34:00Z',
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      ),
    ])

    const then = await givenWhenThen(theCase, appealCase, dto)

    expect(then.error).toBeUndefined()
    expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(1)
  })

  describe('a request already waits on the office', () => {
    let then: Then

    beforeEach(async () => {
      givenEvents([
        event(AppealEventType.APPEALED, defendantId, '2026-06-04T13:34:00Z'),
        event(
          AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
          defendantId,
          '2026-06-09T09:00:00Z',
        ),
      ])

      then = await givenWhenThen(theCase, appealCase, dto)
    })

    it('should succeed without recording or announcing it again', () => {
      expect(then.error).toBeUndefined()
      expect(then.result).toBe(appealCase)
      expectNothingRecorded()
    })
  })

  // The earlier request went with the appeal it was made on.
  it('should take a new request on an appeal filed after the office withdrew the last one', async () => {
    givenEvents([
      event(AppealEventType.APPEALED, defendantId, '2026-06-02T09:00:00Z'),
      event(
        AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
        defendantId,
        '2026-06-02T10:00:00Z',
      ),
      event(
        AppealEventType.APPEAL_WITHDRAWN,
        defendantId,
        '2026-06-03T09:00:00Z',
        UserRole.PUBLIC_PROSECUTOR_STAFF,
      ),
      event(AppealEventType.APPEALED, defendantId, '2026-06-04T09:00:00Z'),
    ])

    const then = await givenWhenThen(theCase, appealCase, dto)

    expect(then.error).toBeUndefined()
    expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(queueMessagesAfterCommit).toHaveBeenCalledTimes(1)
  })

  describe('requests that are not allowed', () => {
    it('should reject a request that names no defendant', async () => {
      const then = await givenWhenThen(theCase, appealCase, {
        eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
      })

      expect(then.error).toBeInstanceOf(BadRequestException)
      expectNothingRecorded()
    })

    it('should reject a request that names a civil claimant', async () => {
      const then = await givenWhenThen(theCase, appealCase, {
        ...dto,
        civilClaimantId: uuid(),
      })

      expect(then.error).toBeInstanceOf(BadRequestException)
      expectNothingRecorded()
    })

    it('should reject a request for a defendant that is not on the case', async () => {
      const then = await givenWhenThen(theCase, appealCase, {
        eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
        defendantId: uuid(),
      })

      expect(then.error).toBeInstanceOf(NotFoundException)
      expectNothingRecorded()
    })

    it('should reject a request for a defendant the user does not defend', async () => {
      givenEvents([
        event(
          AppealEventType.APPEALED,
          otherDefendantId,
          '2026-06-04T13:34:00Z',
        ),
      ])

      const then = await givenWhenThen(theCase, appealCase, {
        eventType: AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
        defendantId: otherDefendantId,
      })

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expectNothingRecorded()
    })

    it('should reject a request on an appeal that is not a verdict appeal', async () => {
      const then = await givenWhenThen(
        theCase,
        { ...appealCase, appealType: AppealCaseType.RULING } as AppealCase,
        dto,
      )

      expect(then.error).toBeInstanceOf(BadRequestException)
      expectNothingRecorded()
    })

    it('should reject a request from the prosecution', async () => {
      const then = await givenWhenThen(theCase, appealCase, dto, {
        id: uuid(),
        role: UserRole.PROSECUTOR,
      } as User)

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expectNothingRecorded()
    })

    it('should reject a request when the defendant has no appeal standing', async () => {
      givenEvents([
        event(AppealEventType.APPEALED, defendantId, '2026-06-04T13:34:00Z'),
        event(
          AppealEventType.APPEAL_WITHDRAWN,
          defendantId,
          '2026-06-05T09:00:00Z',
          UserRole.PUBLIC_PROSECUTOR_STAFF,
        ),
      ])

      const then = await givenWhenThen(theCase, appealCase, dto)

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expectNothingRecorded()
    })

    // The prosecution's appeal regarding the defendant is not the defence's to
    // ask back.
    it('should reject a request when only the prosecution appeals', async () => {
      givenEvents([
        event(
          AppealEventType.APPEALED,
          defendantId,
          '2026-06-04T13:34:00Z',
          UserRole.PROSECUTOR,
        ),
      ])

      const then = await givenWhenThen(theCase, appealCase, dto)

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expectNothingRecorded()
    })

    // The state is read under the lock, not off the appeal case the guard
    // loaded before it.
    it.each([
      AppealCaseState.READY_TO_COMPLETE,
      AppealCaseState.COMPLETED,
      AppealCaseState.WITHDRAWN,
    ])('should reject a request on an appeal that is %s', async (state) => {
      const mockFindById = mockAppealCaseRepositoryService.findById as jest.Mock
      mockFindById.mockResolvedValue({ ...appealCase, appealState: state })

      const then = await givenWhenThen(theCase, appealCase, dto)

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(then.error.message).toBe('The verdict appeal cannot be withdrawn')
      expectNothingRecorded()
    })
  })
})
