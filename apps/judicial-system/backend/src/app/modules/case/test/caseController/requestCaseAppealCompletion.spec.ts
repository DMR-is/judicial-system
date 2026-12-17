import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseNotificationType,
  AppealCaseState,
  AppealCaseType,
  AppealDecisionPartyRole,
  AppealEventType,
  AppealOrigin,
  CaseAppealDecision,
  CaseState,
  CaseTransition,
  CaseType,
  InstitutionType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { nowFactory } from '../../../../factories'
import {
  getOrCreateTransaction,
  queueMessagesAfterCommit,
} from '../../../../middleware'
import { randomDate, runInRequestContext } from '../../../../test'
import {
  AppealCaseRepositoryService,
  AppealDecisionRepositoryService,
  AppealEventLogRepositoryService,
  Case,
  CaseRepositoryService,
} from '../../../repository'

jest.mock('../../../../factories')
jest.mock('../../../../middleware/queueMessagesAfterCommit')

describe('CaseController - Request-case appeal on (re-)completion', () => {
  const date = randomDate()
  const user = {
    id: uuid(),
    role: UserRole.DISTRICT_COURT_JUDGE,
    name: 'Test Judge',
    title: 'dómari',
    nationalId: '9999999999',
    institution: {
      name: 'Héraðsdómur Reykjavíkur',
      type: InstitutionType.DISTRICT_COURT,
    },
  } as User
  const caseId = uuid()
  const defendantId1 = uuid()
  const defendantId2 = uuid()
  const appealCaseId = uuid()
  const createdAppealCase = { id: appealCaseId, caseId }

  let transaction: Transaction
  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockAppealDecisionRepositoryService: AppealDecisionRepositoryService
  let mockAppealEventLogRepositoryService: AppealEventLogRepositoryService
  let mockCaseRepositoryService: CaseRepositoryService
  let accept: (theCase: Case) => Promise<void>

  beforeEach(async () => {
    const {
      appealCaseRepositoryService,
      appealDecisionRepositoryService,
      appealEventLogRepositoryService,
      caseRepositoryService,
      sequelize,
      caseController,
    } = await createTestingCaseModule()

    mockAppealCaseRepositoryService = appealCaseRepositoryService
    mockAppealDecisionRepositoryService = appealDecisionRepositoryService
    mockAppealEventLogRepositoryService = appealEventLogRepositoryService
    mockCaseRepositoryService = caseRepositoryService

    transaction = {
      commit: jest.fn(),
      rollback: jest.fn(),
    } as unknown as Transaction
    const mockTransaction = sequelize.transaction as jest.Mock
    mockTransaction.mockImplementation(
      (fn?: (transaction: Transaction) => unknown) =>
        fn ? fn(transaction) : Promise.resolve(transaction),
    )

    const mockToday = nowFactory as jest.Mock
    mockToday.mockReturnValue(date)
    const mockUpdate = mockCaseRepositoryService.update as jest.Mock
    mockUpdate.mockResolvedValue({})
    const mockFindLiveById = mockCaseRepositoryService.findLiveById as jest.Mock
    mockFindLiveById.mockResolvedValue({})
    const mockCreate = mockAppealCaseRepositoryService.create as jest.Mock
    mockCreate.mockResolvedValue(createdAppealCase)
    // Unless a scenario says who has withdrawn, an appellant still stands.
    ;(
      mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
    ).mockResolvedValue([
      {
        eventType: AppealEventType.APPEALED,
        userRole: UserRole.PROSECUTOR,
        created: date,
      },
    ])

    accept = async (theCase: Case) => {
      // The transition route is guarded by CaseExistsForUpdateGuard, which
      // opens the request transaction before the handler runs. Guards do not
      // execute in controller unit tests, so that is done here instead.
      await runInRequestContext(async () => {
        await getOrCreateTransaction(sequelize)

        await caseController.transition(caseId, user, theCase, {
          transition: CaseTransition.ACCEPT,
        })
      })
    }
  })

  describe('completing a request case where a party appealed in court', () => {
    const courtEndTime = randomDate()
    // Completion reads the in-court stance from the case-level appeal_decision
    // rows (rulingFileId null), not the legacy columns.
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime,
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      await accept(theCase)
    })

    it('should create the appeal case with the court end time as appeal date', () => {
      expect(mockAppealCaseRepositoryService.create).toHaveBeenCalledWith(
        caseId,
        {
          appealType: AppealCaseType.RULING,
          appealState: AppealCaseState.APPEALED,
          appealDate: courtEndTime,
        },
        { transaction },
      )
    })

    it('should not touch appeal_decision rows (the in-court decision already records the appeal)', () => {
      expect(mockAppealDecisionRepositoryService.upsert).not.toHaveBeenCalled()
    })

    it('should register an APPEALED event for the prosecutor who appealed, with the judge as the recording actor', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          caseId,
          appealCaseId,
          eventType: AppealEventType.APPEALED,
          // The appellant's side, not the recording judge's role.
          userRole: UserRole.PROSECUTOR,
          // The prosecution names no party.
          defendantId: undefined,
          civilClaimantId: undefined,
          // Actor snapshot = the confirming judge.
          userId: user.id,
          nationalId: user.nationalId,
        }),
        { transaction },
      )
    })

    it('should not register an APPEALED event for the accused who accepted', () => {
      expect(
        mockAppealEventLogRepositoryService.create,
      ).not.toHaveBeenCalledWith(
        expect.objectContaining({ userRole: UserRole.DEFENDER }),
        expect.anything(),
      )
    })
  })

  describe('completing a request case where one of two defendants appealed in court', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId1,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId2,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      await accept(theCase)
    })

    it('should register one APPEALED event, for the defendant that appealed', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          appealCaseId,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
        }),
        { transaction },
      )
    })
  })

  describe('completing a request case on a legacy collective defence appeal', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.APPEAL,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      await accept(theCase)
    })

    it('should register an APPEALED event for every defendant', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        2,
      )
      for (const defendantId of [defendantId1, defendantId2]) {
        expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
          expect.objectContaining({
            userRole: UserRole.DEFENDER,
            defendantId,
          }),
          { transaction },
        )
      }
    })
  })

  describe('re-completing a request case recorded before decisions were kept per defendant', () => {
    const legacyDefenceEventId = uuid()
    const legacyDefenceEventCreated = new Date('2024-01-10T10:00:00Z')
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId1,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId2,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          // The in-court defence appeal recorded collectively, naming no one
          id: legacyDefenceEventId,
          created: legacyDefenceEventCreated,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
        },
      ])

      await accept(theCase)
    })

    // A defendant that withdrew after the collective event was recorded must
    // not read as having appealed again because the event was replaced.
    it('should give the replacing event the time of the collective one', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          defendantId: defendantId1,
          created: legacyDefenceEventCreated,
        }),
        { transaction },
      )
    })

    it('should replace the collective defence event with one per appealing defendant', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledTimes(
        1,
      )
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
        }),
        { transaction },
      )
      expect(
        mockAppealEventLogRepositoryService.deleteByIds,
      ).toHaveBeenCalledWith([legacyDefenceEventId], { transaction })
    })
  })

  describe('re-completing a request case where one defendant was corrected away', () => {
    const eventId1 = uuid()
    const eventId2 = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId1,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId2,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: eventId1,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
        },
        {
          id: eventId2,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId2,
        },
      ])
      // After the correction only the first defendant's appeal is left: no
      // other appellant keeps the appeal case standing.
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: eventId1,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
          created: date,
        },
      ])

      await accept(theCase)
    })

    it("should remove only that defendant's event", () => {
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(
        mockAppealEventLogRepositoryService.deleteByIds,
      ).toHaveBeenCalledWith([eventId2], { transaction })
    })

    it('should leave the appeal case standing for the defendant that still appeals', () => {
      expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
      expect(queueMessagesAfterCommit).not.toHaveBeenCalledWith(
        expect.objectContaining({
          body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
        }),
      )
    })
  })

  // Two defendants appealed in court and the first has since withdrawn. The
  // correction takes the second one's appeal away, so the only appellant left
  // on the record is one that no longer appeals.
  describe('re-completing a request case where the correction leaves only a withdrawn appellant', () => {
    const appealedAt = new Date('2024-01-10T10:00:00Z')
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId1,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId: defendantId2,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case
    const firstAppealed = {
      id: uuid(),
      eventType: AppealEventType.APPEALED,
      appealOrigin: AppealOrigin.IN_COURT,
      userRole: UserRole.DEFENDER,
      defendantId: defendantId1,
      created: appealedAt,
    }

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        firstAppealed,
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId2,
          created: appealedAt,
        },
      ])
      // As the events stand once the second defendant's has been removed.
      ;(
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock
      ).mockResolvedValue([
        firstAppealed,
        {
          id: uuid(),
          eventType: AppealEventType.APPEAL_WITHDRAWN,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
          created: new Date('2024-01-12T10:00:00Z'),
        },
      ])

      await accept(theCase)
    })

    it('should read the events after reconciling them, in the transaction', () => {
      const reconcile =
        mockAppealEventLogRepositoryService.deleteByIds as jest.Mock
      const read =
        mockAppealEventLogRepositoryService.findAllForAppealCase as jest.Mock

      expect(read).toHaveBeenCalledWith(appealCaseId, { transaction })
      expect(reconcile.mock.invocationCallOrder[0]).toBeLessThan(
        read.mock.invocationCallOrder[0],
      )
    })

    it('should withdraw the appeal case rather than delete it', () => {
      expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
        appealCaseId,
        { appealState: AppealCaseState.WITHDRAWN },
        { transaction },
      )
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })

    it('should queue the appeal withdrawn notification', () => {
      expect(queueMessagesAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MessageType.APPEAL_CASE_NOTIFICATION,
          caseId,
          elementId: appealCaseId,
          body: { type: AppealCaseNotificationType.APPEAL_WITHDRAWN },
        }),
      )
    })
  })

  describe('re-completing a corrected request case where the appeal still stands', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.APPEAL,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.PROSECUTOR,
        },
      ])

      await accept(theCase)
    })

    // Read twice: once to look for an out-of-court appeal, once to reconcile
    // the in-court appellants' events.
    it("should read the appeal case's APPEALED events in the transaction", () => {
      expect(
        (
          mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
        ).mock.calls,
      ).toEqual([
        [appealCaseId, { transaction }],
        [appealCaseId, { transaction }],
      ])
    })

    it('should not create or delete the appeal case', () => {
      expect(mockAppealCaseRepositoryService.create).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })

    it('should leave the already-registered appellant event untouched', () => {
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('re-completing a request case where the correction changed who appeals', () => {
    const prosecutorEventId = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      // Corrected: the prosecutor no longer appeals, the accused now does.
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.APPEAL,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          // Appealed in court, so correcting the record can take it away again.
          id: prosecutorEventId,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.PROSECUTOR,
        },
      ])

      await accept(theCase)
    })

    // A legacy collective defence decision stands for every defendant, so the
    // event names the defendant it covers.
    it('should register an APPEALED event for the newly appealing defendant', () => {
      expect(mockAppealEventLogRepositoryService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          appealCaseId,
          eventType: AppealEventType.APPEALED,
          userRole: UserRole.DEFENDER,
          defendantId: defendantId1,
        }),
        { transaction },
      )
    })

    it('should remove the appellant event of the side corrected away', () => {
      expect(
        mockAppealEventLogRepositoryService.deleteByIds,
      ).toHaveBeenCalledWith([prosecutorEventId], { transaction })
    })

    it('should not create or delete the appeal case itself', () => {
      expect(mockAppealCaseRepositoryService.create).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })
  })

  describe('re-completing a request case whose appeal was corrected away entirely', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.PROSECUTOR,
        },
      ])

      await accept(theCase)
    })

    it('should delete the stranded appeal case and its events', () => {
      expect(
        mockAppealEventLogRepositoryService.deleteByAppealCaseId,
      ).toHaveBeenCalledWith(appealCaseId, { transaction })
      expect(mockAppealCaseRepositoryService.delete).toHaveBeenCalledWith(
        appealCaseId,
        { transaction },
      )
    })
  })

  // Once the appeal has left the district court its in-court decisions are
  // locked, so the appellants cannot have changed. The events are part of the
  // record Landsréttur received - a defence event from before appeals were
  // recorded per defendant must not be rewritten with the judge as actor.
  describe('re-completing a request case on a legacy defence appeal that has progressed', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.RECEIVED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          // The collective decision, standing for both defendants
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.APPEAL,
        },
      ],
      defendants: [{ id: defendantId1 }, { id: defendantId2 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.DEFENDER,
        },
      ])

      await accept(theCase)
    })

    it('should leave the appellant events as they are', () => {
      expect(mockAppealEventLogRepositoryService.create).not.toHaveBeenCalled()
      expect(
        mockAppealEventLogRepositoryService.deleteByIds,
      ).not.toHaveBeenCalled()
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })
  })

  describe('re-completing a request case whose appeal has progressed past the district court', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      // The appeal has been received by the court of appeals.
      appealCase: { id: appealCaseId, appealState: AppealCaseState.RECEIVED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.ACCEPT,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    it('should reject the correction and delete nothing', async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.IN_COURT,
          userRole: UserRole.PROSECUTOR,
        },
      ])

      await expect(accept(theCase)).rejects.toBeInstanceOf(BadRequestException)
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })
  })

  // The appeal was filed by a party, not recorded in the court record, so it
  // has no decision = APPEAL row. Re-completing after a correction must not
  // read that absence as "nobody appealed" - doing so used to delete the appeal
  // along with the briefs and statements filed for it.
  describe('re-completing a request case whose appeal was made out of court', () => {
    const outOfCourtEventId = uuid()
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.APPEALED },
      // Nobody appealed in court - the defence postponed and then appealed
      // itself within the deadline.
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.POSTPONE,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    beforeEach(async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: outOfCourtEventId,
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.OUT_OF_COURT,
          userRole: UserRole.DEFENDER,
        },
      ])

      await accept(theCase)
    })

    it('should keep the appeal case', () => {
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
      expect(
        mockAppealEventLogRepositoryService.deleteByAppealCaseId,
      ).not.toHaveBeenCalled()
    })

    it('should keep the appellant event', () => {
      expect(
        mockAppealEventLogRepositoryService.deleteByIds,
      ).not.toHaveBeenCalledWith([outOfCourtEventId], { transaction })
    })

    it('should not clear the legacy postponed appeal dates', () => {
      expect(mockCaseRepositoryService.update).not.toHaveBeenCalledWith(
        caseId,
        expect.objectContaining({ accusedPostponedAppealDate: null }),
        { transaction },
      )
    })
  })

  describe('re-completing a progressed request case whose appeal was made out of court', () => {
    const theCase = {
      id: caseId,
      type: CaseType.CUSTODY,
      state: CaseState.RECEIVED,
      courtEndTime: randomDate(),
      appealCase: { id: appealCaseId, appealState: AppealCaseState.RECEIVED },
      appealDecisions: [
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          decision: CaseAppealDecision.POSTPONE,
        },
      ],
      defendants: [{ id: defendantId1 }],
    } as Case

    // The correction is not removing this appeal, so it must not be blocked as
    // if it were.
    it('should allow the correction and keep the appeal', async () => {
      ;(
        mockAppealEventLogRepositoryService.findAppealedEventsForAppealCase as jest.Mock
      ).mockResolvedValue([
        {
          id: uuid(),
          eventType: AppealEventType.APPEALED,
          appealOrigin: AppealOrigin.OUT_OF_COURT,
          userRole: UserRole.DEFENDER,
        },
      ])

      await expect(accept(theCase)).resolves.not.toThrow()
      expect(mockAppealCaseRepositoryService.delete).not.toHaveBeenCalled()
    })
  })
})
