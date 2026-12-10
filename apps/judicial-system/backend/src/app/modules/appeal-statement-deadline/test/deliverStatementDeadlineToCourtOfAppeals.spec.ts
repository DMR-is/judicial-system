import { v4 as uuid } from 'uuid'

import type { Logger } from '@judicial/logging'

import {
  AppealCaseType,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingAppealStatementDeadlineModule } from './createTestingAppealStatementDeadlineModule'

import { CourtService } from '../../court'
import {
  AppealCase,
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

  // The row as it stands at delivery: given on the first, extended since.
  const created = new Date('2026-06-01T10:00:00.000Z')
  const modified = new Date('2026-06-08T10:00:00.000Z')
  const rowDeadline = new Date('2026-06-29T00:00:00.000Z')

  // The values of an earlier grant, carried by its message.
  const grantedDate = new Date('2026-06-03T10:00:00.000Z')
  const grantDeadline = new Date('2026-06-22T00:00:00.000Z')

  const row = (fields: Partial<AppealStatementDeadline> = {}) =>
    ({
      id: uuid(),
      caseId,
      appealCaseId,
      created,
      modified,
      deadline: rowDeadline,
      ...fields,
    } as AppealStatementDeadline)

  const prosecutionDeadline = row()
  const defendantDeadline = row({ defendantId })
  const civilClaimantDeadline = row({ civilClaimantId })

  const verdictAppeal = {
    id: appealCaseId,
    appealType: AppealCaseType.VERDICT,
    appealCaseNumber,
    statementDeadlines: [
      prosecutionDeadline,
      defendantDeadline,
      civilClaimantDeadline,
    ],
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

  describe('a message carrying its grant', () => {
    it("sends a defendant's first deadline as it was granted, not as the row stands", async () => {
      const result = await deliver(defendantDeadline.id, {
        extended: false,
        deadline: grantDeadline,
        grantedDate,
      })

      expect(result).toEqual({ delivered: true })
      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: defendantDeadline.id,
        grantedTo: 'Ákærði',
        name: 'Jón Prófari',
        nationalId: '0000000000',
        grantedDate,
        deadline: grantDeadline,
        extended: false,
      })
    })

    it("sends a civil claimant's extension as it was granted", async () => {
      await deliver(civilClaimantDeadline.id, {
        extended: true,
        deadline: grantDeadline,
        grantedDate,
      })

      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: civilClaimantDeadline.id,
        grantedTo: 'Brotaþoli',
        name: 'Gunna Dæmi',
        nationalId: '0000000000',
        grantedDate,
        deadline: grantDeadline,
        extended: true,
      })
    })
  })

  // Queued when the case number is registered: the robot must see every
  // deadline as new first, even one extended before the number came.
  describe('a message without its grant', () => {
    it('sends the prosecution its deadline from the row as a first deadline', async () => {
      const result = await deliver(prosecutionDeadline.id)

      expect(result).toEqual({ delivered: true })
      expect(sent()).toHaveBeenCalledWith(user, caseId, appealCaseNumber, {
        id: prosecutionDeadline.id,
        grantedTo: 'Ákæruvaldið',
        name: undefined,
        nationalId: undefined,
        grantedDate: created,
        deadline: rowDeadline,
        extended: false,
      })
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

  // The row is deleted with its party, so retrying could never succeed.
  it('sends nothing for a deadline the appeal no longer has', async () => {
    const result = await deliver(uuid())

    expect(result).toEqual({ delivered: true })
    expect(sent()).not.toHaveBeenCalled()
    expect(mockLogger.warn).toHaveBeenCalled()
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

  it('does not deliver when the court service fails', async () => {
    sent().mockRejectedValueOnce(new Error('Some error'))

    const result = await deliver(prosecutionDeadline.id)

    expect(result).toEqual({ delivered: false })
    expect(mockLogger.error).toHaveBeenCalled()
  })
})
