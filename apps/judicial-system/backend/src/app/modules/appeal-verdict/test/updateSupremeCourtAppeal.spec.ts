import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import {
  AppealCaseState,
  AppealEventType,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealVerdictModule } from './createTestingAppealVerdictModule'

import { nowFactory } from '../../../factories'
import { getOrCreateTransaction } from '../../../middleware'
import { runInRequestContext } from '../../../test'
import {
  AppealVerdict,
  AppealVerdictRepositoryService,
  Case,
  Defendant,
} from '../../repository'
import { AppealVerdictController } from '../appealVerdict.controller'

jest.mock('../../../factories')

describe('AppealVerdictController - Update supreme court appeal', () => {
  const now = new Date('2026-12-01T10:00:00.000Z')
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const appealVerdictId = uuid()

  const defendant = { id: defendantId } as Defendant

  const caseWith = (appeal: Record<string, unknown> = {}) =>
    ({
      id: caseId,
      verdictAppealCase: {
        id: appealCaseId,
        appealState: AppealCaseState.COMPLETED,
        appealEventLogs: [
          {
            defendantId,
            eventType: AppealEventType.APPEALED,
            created: new Date('2026-01-01'),
            userRole: UserRole.DEFENDER,
          },
        ],
        ...appeal,
      },
    } as unknown as Case)

  let repositoryService: jest.Mocked<AppealVerdictRepositoryService>
  let sequelize: Sequelize
  let transaction: Transaction
  let controller: AppealVerdictController

  const updateSupremeCourtAppeal = (
    isAppealedToSupremeCourt: boolean,
    theCase: Case = caseWith(),
    theDefendant: Defendant = defendant,
  ) =>
    runInRequestContext(async () => {
      await getOrCreateTransaction(sequelize)

      return controller.updateSupremeCourtAppeal(
        caseId,
        theDefendant.id,
        theCase,
        theDefendant,
        { isAppealedToSupremeCourt },
      )
    })

  const givenRow = (row: Partial<AppealVerdict> | null) =>
    repositoryService.findByDefendantIdForUpdate.mockResolvedValue(
      row && ({ id: appealVerdictId, ...row } as AppealVerdict),
    )

  beforeEach(async () => {
    const testingModule = await createTestingAppealVerdictModule()

    repositoryService =
      testingModule.appealVerdictRepositoryService as jest.Mocked<AppealVerdictRepositoryService>
    sequelize = testingModule.sequelize
    controller = testingModule.appealVerdictController

    transaction = {} as Transaction
    ;(sequelize.transaction as jest.Mock).mockResolvedValue(transaction)
    ;(nowFactory as jest.Mock).mockReturnValue(now)
  })

  it.each<[string, Case, Defendant]>([
    ['the case has no verdict appeal', { id: caseId } as Case, defendant],
    [
      'the verdict appeal is not completed',
      caseWith({ appealState: AppealCaseState.RECEIVED }),
      defendant,
    ],
    [
      'the defendant is not a party to the appeal',
      caseWith(),
      { id: uuid() } as Defendant,
    ],
    [
      'the defendant has been sent to the prison admin',
      caseWith(),
      { id: defendantId, isSentToPrisonAdmin: true } as Defendant,
    ],
    [
      'the defendant is closed without enforcement',
      caseWith(),
      { id: defendantId, isClosedWithoutEnforcement: true } as Defendant,
    ],
  ])('refuses to mark when %s', async (_, theCase, theDefendant) => {
    givenRow({})

    await expect(
      updateSupremeCourtAppeal(true, theCase, theDefendant),
    ).rejects.toThrow(BadRequestException)
    expect(repositoryService.update).not.toHaveBeenCalled()
  })

  it('marks an existing row with the current time', async () => {
    givenRow({})

    await updateSupremeCourtAppeal(true)

    expect(repositoryService.update).toHaveBeenCalledWith(
      appealVerdictId,
      { appealDate: now },
      { transaction },
    )
  })

  it('creates a marked row when none exists', async () => {
    givenRow(null)

    await updateSupremeCourtAppeal(true)

    expect(repositoryService.create).toHaveBeenCalledWith(
      { caseId, appealCaseId, defendantId, appealDate: now },
      { transaction },
    )
  })

  it('keeps the date of a verdict that is already marked', async () => {
    const appealDate = new Date('2026-11-01T10:00:00.000Z')
    givenRow({ appealDate })

    const result = await updateSupremeCourtAppeal(true)

    expect(result?.appealDate).toEqual(appealDate)
    expect(repositoryService.update).not.toHaveBeenCalled()
  })

  it.each([
    ['in the hands of the office', {}],
    ['sent to the prison admin', { isSentToPrisonAdmin: true }],
    ['closed without enforcement', { isClosedWithoutEnforcement: true }],
  ])('clears the date for a defendant %s', async (_, state) => {
    givenRow({ appealDate: new Date('2026-11-01T10:00:00.000Z') })

    await updateSupremeCourtAppeal(false, caseWith(), {
      id: defendantId,
      ...state,
    } as Defendant)

    expect(repositoryService.update).toHaveBeenCalledWith(
      appealVerdictId,
      { appealDate: null },
      { transaction },
    )
  })

  it('creates no row when there is no mark to remove', async () => {
    givenRow(null)

    expect(await updateSupremeCourtAppeal(false)).toBeNull()
    expect(repositoryService.create).not.toHaveBeenCalled()
  })
})
