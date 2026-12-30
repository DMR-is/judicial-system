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
  const appealDate = new Date('2026-11-20T00:00:00.000Z')
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const appealVerdictId = uuid()

  const defendant = { id: defendantId } as Defendant

  const theCase = {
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
    },
  } as Case

  let repositoryService: jest.Mocked<AppealVerdictRepositoryService>
  let sequelize: Sequelize
  let transaction: Transaction
  let controller: AppealVerdictController

  const updateSupremeCourtAppeal = (
    date: Date | null,
    theDefendant: Defendant = defendant,
  ) =>
    runInRequestContext(async () => {
      await getOrCreateTransaction(sequelize)

      return controller.updateSupremeCourtAppeal(
        caseId,
        theDefendant.id,
        theCase,
        theDefendant,
        { appealDate: date },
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

  it.each<[string, Date, Defendant]>([
    [
      'the defendant is not a party to the appeal',
      appealDate,
      { id: uuid() } as Defendant,
    ],
    [
      'the defendant has been sent to the prison admin',
      appealDate,
      { id: defendantId, isSentToPrisonAdmin: true } as Defendant,
    ],
    [
      'the defendant is closed without enforcement',
      appealDate,
      { id: defendantId, isClosedWithoutEnforcement: true } as Defendant,
    ],
    [
      'the date is in the future',
      new Date('2026-12-02T00:00:00.000Z'),
      defendant,
    ],
  ])('refuses an appeal when %s', async (_, date, theDefendant) => {
    givenRow({})

    await expect(updateSupremeCourtAppeal(date, theDefendant)).rejects.toThrow(
      BadRequestException,
    )
    expect(repositoryService.update).not.toHaveBeenCalled()
  })

  it.each([
    ['a verdict without an appeal', {}],
    [
      'a verdict with another date',
      { appealDate: new Date('2026-11-01T00:00:00.000Z') },
    ],
  ])('writes the given date on %s', async (_, row) => {
    givenRow(row)

    await updateSupremeCourtAppeal(appealDate)

    expect(repositoryService.update).toHaveBeenCalledWith(
      appealVerdictId,
      { appealDate },
      { transaction },
    )
  })

  it('creates a row with the given date when none exists', async () => {
    givenRow(null)

    await updateSupremeCourtAppeal(appealDate)

    expect(repositoryService.create).toHaveBeenCalledWith(
      { caseId, appealCaseId, defendantId, appealDate },
      { transaction },
    )
  })

  it.each([
    ['in the hands of the office', {}],
    ['sent to the prison admin', { isSentToPrisonAdmin: true }],
    ['closed without enforcement', { isClosedWithoutEnforcement: true }],
  ])('clears the date for a defendant %s', async (_, state) => {
    givenRow({ appealDate: new Date('2026-11-01T10:00:00.000Z') })

    await updateSupremeCourtAppeal(null, {
      id: defendantId,
      ...state,
    } as Defendant)

    expect(repositoryService.update).toHaveBeenCalledWith(
      appealVerdictId,
      { appealDate: null },
      { transaction },
    )
  })

  it('creates no row when there is no appeal to remove', async () => {
    givenRow(null)

    expect(await updateSupremeCourtAppeal(null)).toBeNull()
    expect(repositoryService.create).not.toHaveBeenCalled()
  })
})
