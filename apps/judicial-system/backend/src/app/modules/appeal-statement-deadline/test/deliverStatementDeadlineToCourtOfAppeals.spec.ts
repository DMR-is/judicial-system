import { v4 as uuid } from 'uuid'

import { NotFoundException } from '@nestjs/common'

import type { Logger } from '@judicial/logging'

import {
  AppealCaseType,
  AppealEventType,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealStatementDeadlineModule } from './createTestingAppealStatementDeadlineModule'

import { CourtService } from '../../court'
import {
  AppealCase,
  AppealEventLog,
  AppealStatementDeadline,
  Case,
  CivilClaimant,
  Defendant,
} from '../../repository'
import { DeliverStatementDeadlineDto } from '../dto/deliverStatementDeadline.dto'
import { InternalAppealStatementDeadlineController } from '../internalAppealStatementDeadline.controller'

describe('InternalAppealStatementDeadlineController - Deliver statement deadline to court of appeals', () => {
  const caseId = uuid()
  const appealCaseId = uuid()
  const defendantId = uuid()
  const civilClaimantId = uuid()
  const appealCaseNumber = '100/2026'
  const user = {
    id: uuid(),
    role: UserRole.COURT_OF_APPEALS_ASSISTANT,
  } as User

  const theCase = {
    id: caseId,
    defendants: [
      { id: defendantId, name: 'Jón Prófari', nationalId: '0000000000' },
    ] as Defendant[],
    civilClaimants: [
      { id: civilClaimantId, name: 'Gunna Dæmi', nationalId: '0000000000' },
    ] as CivilClaimant[],
  } as Case

  const created = new Date('2026-06-01T10:00:00.000Z')
  const modified = new Date('2026-06-08T10:00:00.000Z')
  const deadlineDate = new Date('2026-06-22T00:00:00.000Z')

  const row = (fields: Partial<AppealStatementDeadline> = {}) =>
    ({
      id: uuid(),
      caseId,
      appealCaseId,
      created,
      modified,
      deadline: deadlineDate,
      ...fields,
    } as AppealStatementDeadline)

  const prosecutionDeadline = row()
  const defendantDeadline = row({ defendantId })
  const civilClaimantDeadline = row({ civilClaimantId })

  const olderExtension = new Date('2026-06-03T10:00:00.000Z')
  const latestExtension = new Date('2026-06-06T10:00:00.000Z')
  const otherPartyExtension = new Date('2026-06-07T10:00:00.000Z')

  const extensionEvent = (
    createdAt: Date,
    party: Partial<AppealEventLog> = {},
  ) =>
    ({
      eventType: AppealEventType.STATEMENT_DEADLINE_EXTENDED,
      created: createdAt,
      ...party,
    } as AppealEventLog)

  // The latest of this defendant's two extensions is listed first, so the
  // choice cannot come from the order, and another party's later extension
  // must not be taken.
  const appealEventLogs = [
    extensionEvent(latestExtension, { defendantId }),
    extensionEvent(olderExtension, { defendantId }),
    extensionEvent(otherPartyExtension, { civilClaimantId }),
    {
      eventType: AppealEventType.STATEMENT_DEADLINE_SET,
      created,
      defendantId,
    } as AppealEventLog,
  ]

  const verdictAppeal = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
    statementDeadlines: [
      prosecutionDeadline,
      defendantDeadline,
      civilClaimantDeadline,
    ],
    appealEventLogs,
  } as AppealCase

  let controller: InternalAppealStatementDeadlineController
  let mockCourtService: CourtService
  let mockLogger: Logger

  beforeEach(async () => {
    const module = await createTestingAppealStatementDeadlineModule()

    controller = module.internalAppealStatementDeadlineController
    mockCourtService = module.courtService
    mockLogger = module.logger

    // The automocks live on shared prototypes, so calls from one test would
    // otherwise be counted in the next.
    jest.clearAllMocks()
    ;(
      mockCourtService.updateVerdictAppealCaseWithStatementDeadline as jest.Mock
    ).mockResolvedValue({})
  })

  const deliver = (
    statementDeadlineId: string,
    body: Partial<DeliverStatementDeadlineDto> = {},
    appealCase: AppealCase = verdictAppeal,
  ) =>
    controller.deliverStatementDeadlineToCourtOfAppeals(
      caseId,
      appealCase.id,
      statementDeadlineId,
      theCase,
      appealCase,
      { user, ...body },
    )

  const sent = () =>
    mockCourtService.updateVerdictAppealCaseWithStatementDeadline as jest.Mock

  describe('a first deadline', () => {
    it('sends the prosecution its deadline, with no name or national id', async () => {
      const result = await deliver(prosecutionDeadline.id)

      expect(result).toEqual({ delivered: true })
      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: prosecutionDeadline.id,
        grantedTo: 'Ákæruvaldið',
        name: undefined,
        nationalId: undefined,
        grantedDate: created,
        deadline: deadlineDate,
        extended: false,
      })
    })

    it("sends a defendant's deadline with the defendant's name and national id", async () => {
      await deliver(defendantDeadline.id, { extended: false })

      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: defendantDeadline.id,
        grantedTo: 'Ákærði',
        name: 'Jón Prófari',
        nationalId: '0000000000',
        grantedDate: created,
        deadline: deadlineDate,
        extended: false,
      })
    })

    it("sends a civil claimant's deadline with the civil claimant's name and national id", async () => {
      await deliver(civilClaimantDeadline.id)

      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: civilClaimantDeadline.id,
        grantedTo: 'Brotaþoli',
        name: 'Gunna Dæmi',
        nationalId: '0000000000',
        grantedDate: created,
        deadline: deadlineDate,
        extended: false,
      })
    })

    // The robot sees every deadline as new first, even one extended before
    // the case number was registered.
    it('sends the date the deadline was first given, though it has been extended', async () => {
      await deliver(defendantDeadline.id)

      expect(sent()).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expect.objectContaining({ grantedDate: created, extended: false }),
      )
    })
  })

  describe('an extension', () => {
    it("sends the date of the party's latest extension", async () => {
      await deliver(defendantDeadline.id, { extended: true })

      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: defendantDeadline.id,
        grantedTo: 'Ákærði',
        name: 'Jón Prófari',
        nationalId: '0000000000',
        grantedDate: latestExtension,
        deadline: deadlineDate,
        extended: true,
      })
    })

    it('falls back to when the row was changed when no extension event is found', async () => {
      await deliver(prosecutionDeadline.id, { extended: true })

      expect(sent()).toHaveBeenCalledWith(
        user,
        caseId,
        appealCaseNumber,
        expect.objectContaining({ grantedDate: modified, extended: true }),
      )
    })
  })

  it('names a party no longer on the case without a name or national id', async () => {
    const goneDeadline = row({ defendantId: uuid() })

    const result = await deliver(goneDeadline.id, undefined, {
      ...verdictAppeal,
      statementDeadlines: [goneDeadline],
    } as AppealCase)

    expect(result).toEqual({ delivered: true })
    expect(sent()).toHaveBeenCalledWith(
      user,
      caseId,
      appealCaseNumber,
      expect.objectContaining({
        grantedTo: 'Ákærði',
        name: undefined,
        nationalId: undefined,
      }),
    )
  })

  // A ruling appeal has no statement deadlines for the robot; the message is
  // done with rather than retried.
  it('sends nothing for a ruling appeal', async () => {
    const result = await deliver(prosecutionDeadline.id, undefined, {
      ...verdictAppeal,
      appealType: AppealCaseType.RULING,
    } as AppealCase)

    expect(result).toEqual({ delivered: true })
    expect(sent()).not.toHaveBeenCalled()
  })

  it('does not deliver without a case number', async () => {
    const result = await deliver(prosecutionDeadline.id, undefined, {
      ...verdictAppeal,
      appealCaseNumber: undefined,
    } as AppealCase)

    expect(result).toEqual({ delivered: false })
    expect(sent()).not.toHaveBeenCalled()
    expect(mockLogger.error).toHaveBeenCalled()
  })

  it('refuses a deadline the appeal does not have', async () => {
    await expect(deliver(uuid())).rejects.toBeInstanceOf(NotFoundException)

    expect(sent()).not.toHaveBeenCalled()
  })

  it('does not deliver when the court service fails', async () => {
    sent().mockRejectedValueOnce(new Error('Some error'))

    const result = await deliver(prosecutionDeadline.id)

    expect(result).toEqual({ delivered: false })
    expect(mockLogger.error).toHaveBeenCalled()
  })
})
