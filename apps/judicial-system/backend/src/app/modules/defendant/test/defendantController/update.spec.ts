import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseState,
  AppealEventType,
  CaseIndictmentRulingDecision,
  CaseType,
  DefendantEventType,
  DefendantNotificationType,
  DefenderChoice,
  IndictmentCaseReviewDecision,
  RequestCaseNotificationType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingDefendantModule } from '../createTestingDefendantModule'

import { runInRequestContext } from '../../../../test'
import { AppealCaseService } from '../../../appeal-case/appealCase.service'
import {
  AppealCase,
  Case,
  Defendant,
  DefendantEventLogRepositoryService,
  DefendantRepositoryService,
} from '../../../repository'
import { UpdateDefendantDto } from '../../dto/updateDefendant.dto'

interface Then {
  result: Defendant
  error: Error
}

type GivenWhenThen = (
  defendantUpdate: UpdateDefendantDto,
  type: CaseType,
  courtCaseNumber?: string,
  existingDefendant?: Defendant,
  caseOverrides?: Partial<Case>,
) => Promise<Then>

describe('DefendantController - Update', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const defendantId = uuid()
  const defendant = {
    id: defendantId,
    caseId,
    nationalId: uuid(),
    defenderEmail: uuid(),
  } as Defendant

  let mockQueuedMessages: Message[]
  let mockDefendantRepositoryService: DefendantRepositoryService
  let mockDefendantEventLogRepositoryService: DefendantEventLogRepositoryService
  let mockAppealCaseService: AppealCaseService
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const {
      queuedMessagesAfterCommit,
      sequelize,
      defendantRepositoryService,
      defendantEventLogRepositoryService,
      appealCaseService,
      defendantController,
    } = await createTestingDefendantModule()

    mockQueuedMessages = queuedMessagesAfterCommit
    mockDefendantRepositoryService = defendantRepositoryService
    mockDefendantEventLogRepositoryService = defendantEventLogRepositoryService
    mockAppealCaseService = appealCaseService

    const mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
    mockUpdate.mockRejectedValue(new Error('Some error'))

    givenWhenThen = async (
      defendantUpdate: UpdateDefendantDto,
      type: CaseType,
      courtCaseNumber?: string,
      existingDefendant?: Defendant,
      caseOverrides: Partial<Case> = {},
    ) => {
      const then = {} as Then

      // Guards do not execute in controller unit tests, so the request
      // context the handler takes its transaction from is set up here.
      try {
        await runInRequestContext(async () => {
          then.result = await defendantController.update(
            caseId,
            defendantId,
            user,
            { id: caseId, courtCaseNumber, type, ...caseOverrides } as Case,
            existingDefendant ?? defendant,
            defendantUpdate,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('defendant updated', () => {
    const defendantUpdate = { noNationalId: true }
    const updatedDefendant = { ...defendant, ...defendantUpdate }
    let then: Then

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      then = await givenWhenThen(defendantUpdate, CaseType.CUSTODY)
    })

    it('should update the defendant without queuing', () => {
      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        defendantUpdate,
        { transaction },
      )
      expect(then.result).toBe(updatedDefendant)
      expect(mockQueuedMessages).toEqual([])
    })
  })

  describe('defendant updated after case is delivered to court', () => {
    const defendantUpdate = { name: 'John Doe' }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, uuid())
    })

    it('should not queue', () => {
      expect(mockQueuedMessages).toEqual([])
    })
  })

  describe('defendant nationalId removed after case is delivered to court', () => {
    const defendantUpdate = { noNationalId: true }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.CUSTODY, uuid())
    })

    it('should queue messages', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.DELIVERY_TO_COURT_REQUEST_DEFENDANT,
          user,
          caseId,
          elementId: defendantId,
        },
      ])
    })
  })

  describe('defendant nationalId changed after case is delivered to court', () => {
    const defendantUpdate = { nationalId: uuid() }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.TELECOMMUNICATIONS, uuid())
    })

    it('should queue messages', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.NOTIFICATION,
          user,
          caseId,
          body: {
            type: RequestCaseNotificationType.DEFENDANTS_NOT_UPDATED_AT_COURT,
          },
        },
        {
          type: MessageType.DELIVERY_TO_COURT_REQUEST_DEFENDANT,
          user,
          caseId,
          elementId: defendantId,
        },
      ])
    })
  })

  describe('defendant defenderEmail changed after case is delivered to court', () => {
    const defendantUpdate = { defenderEmail: 'new-defender@example.is' }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.CUSTODY, uuid())
    })

    it('should queue court delivery messages for the defendant', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.DELIVERY_TO_COURT_REQUEST_DEFENDANT,
          user,
          caseId,
          elementId: defendantId,
        },
      ])
    })
  })

  describe('defendant defenderName changed after case is delivered to court', () => {
    const defendantUpdate = { defenderName: 'New Defender Name' }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.CUSTODY, uuid())
    })

    it('should queue court delivery messages for the defendant', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.DELIVERY_TO_COURT_REQUEST_DEFENDANT,
          user,
          caseId,
          elementId: defendantId,
        },
      ])
    })
  })

  describe.each([
    { isDefenderChoiceConfirmed: true, shouldSendEmail: true },
    { isDefenderChoiceConfirmed: false, shouldSendEmail: false },
  ])(
    "defendant's defender choice is changed",
    ({ isDefenderChoiceConfirmed, shouldSendEmail }) => {
      const defendantUpdate = { isDefenderChoiceConfirmed }
      const updatedDefendant = {
        defenderChoice: DefenderChoice.CHOOSE,
        ...defendant,
        ...defendantUpdate,
      }

      beforeEach(async () => {
        const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
        mockUpdate.mockResolvedValueOnce(updatedDefendant)

        await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, uuid())
      })

      if (shouldSendEmail) {
        it('should queue messages if defender has been confirmed', () => {
          expect(mockQueuedMessages).toEqual([
            {
              type: MessageType.DELIVERY_TO_COURT_INDICTMENT_DEFENDANT,
              user,
              caseId,
              elementId: defendantId,
            },
            {
              type: MessageType.DEFENDANT_NOTIFICATION,
              caseId,
              body: { type: DefendantNotificationType.DEFENDER_ASSIGNED },
              elementId: defendantId,
            },
            {
              type: MessageType.DEFENDANT_NOTIFICATION,
              caseId,
              user,
              body: {
                type: DefendantNotificationType.DEFENDER_COURT_DATE_FOLLOW_UP,
              },
              elementId: defendantId,
            },
          ])
        })
      } else {
        it('should not queue message if defender has not been confirmed', () => {
          expect(mockQueuedMessages).toEqual([])
        })
      }
    },
  )

  describe('defendant in indictment is sent to prison admin', () => {
    const defendantUpdate = { isSentToPrisonAdmin: true }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, caseId)
    })

    it('should queue messages', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.DEFENDANT_NOTIFICATION,
          caseId,
          elementId: defendantId,
          body: {
            type: DefendantNotificationType.INDICTMENT_SENT_TO_PRISON_ADMIN,
          },
        },
      ])
    })
  })

  describe('defendant in indictment is withdrawn from prison admin', () => {
    const defendantUpdate = { isSentToPrisonAdmin: false }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, caseId)
    })

    it('should queue messages for indictment withdrawn from prison admin', () => {
      expect(mockQueuedMessages).toEqual([
        {
          type: MessageType.DEFENDANT_NOTIFICATION,
          caseId,
          elementId: defendantId,
          body: {
            type: DefendantNotificationType.INDICTMENT_WITHDRAWN_FROM_PRISON_ADMIN,
          },
        },
      ])
    })
  })

  describe('defendant in indictment is closed without enforcement', () => {
    const defendantUpdate = { isClosedWithoutEnforcement: true }
    const updatedDefendant = { ...defendant, ...defendantUpdate }

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, caseId)
    })

    it('should create a defendant event with the user', () => {
      expect(
        mockDefendantEventLogRepositoryService.createWithUser,
      ).toHaveBeenCalledWith(
        DefendantEventType.CLOSED_WITHOUT_ENFORCEMENT,
        caseId,
        defendantId,
        user,
        transaction,
      )
    })

    it('should not queue messages', () => {
      expect(mockQueuedMessages).toEqual([])
    })
  })

  describe('defendant in indictment is already closed without enforcement', () => {
    const defendantUpdate = { isClosedWithoutEnforcement: true }
    const existingDefendant = {
      ...defendant,
      isClosedWithoutEnforcement: true,
    } as Defendant

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(existingDefendant)

      await givenWhenThen(
        defendantUpdate,
        CaseType.INDICTMENT,
        caseId,
        existingDefendant,
      )
    })

    it('should not create a defendant event', () => {
      expect(
        mockDefendantEventLogRepositoryService.createWithUser,
      ).not.toHaveBeenCalled()
      expect(
        mockDefendantEventLogRepositoryService.create,
      ).not.toHaveBeenCalled()
    })
  })

  describe('defendant in request case is closed without enforcement', () => {
    const defendantUpdate = { isClosedWithoutEnforcement: true }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(defendantUpdate, CaseType.CUSTODY, caseId)
    })

    it('should reject the update', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  describe('defendant in indictment is reopened through a defendant update', () => {
    const defendantUpdate = { isClosedWithoutEnforcement: false }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, caseId)
    })

    it('should reject the update', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  describe('defendant sent to prison admin is closed without enforcement', () => {
    const defendantUpdate = { isClosedWithoutEnforcement: true }
    const existingDefendant = {
      ...defendant,
      isSentToPrisonAdmin: true,
    } as Defendant
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        defendantUpdate,
        CaseType.INDICTMENT,
        caseId,
        existingDefendant,
      )
    })

    it('should reject the update', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  describe('defendant is sent to prison admin and closed without enforcement in the same update', () => {
    const defendantUpdate = {
      isClosedWithoutEnforcement: true,
      isSentToPrisonAdmin: true,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(defendantUpdate, CaseType.INDICTMENT, caseId)
    })

    it('should reject the update', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  // The reviewer's decision is the prosecution's verdict appeal or its absence;
  // once the court of appeals has received the appeal it is made.
  describe('review decision changed after the court of appeals received the verdict appeal', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(
        { indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        {
          verdictAppealCase: {
            appealState: AppealCaseState.RECEIVED,
            appealEventLogs: [
              {
                eventType: AppealEventType.APPEALED,
                defendantId,
                userRole: UserRole.PROSECUTOR,
                created: new Date(),
              },
            ],
          } as AppealCase,
        },
      )
    })

    it('should reject the update', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        'The review decision cannot change once the court of appeals has received the verdict appeal',
      )
      expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
    })
  })

  // The decision is made for the defendants the appeal concerns. A
  // co-defendant who neither appealed nor was appealed against is still the
  // reviewer's to decide on, whatever state the appeal of the others is in -
  // locked, they would be left undecided for good.
  describe.each([
    AppealCaseState.RECEIVED,
    AppealCaseState.READY_TO_COMPLETE,
    AppealCaseState.COMPLETED,
  ])(
    'review decision of a co-defendant the verdict appeal does not concern, while the appeal is %s',
    (appealState) => {
      const updatedDefendant = {
        ...defendant,
        indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
      }
      const verdictAppealOf = (appealEventLogs: unknown[]) =>
        ({ appealState, appealEventLogs } as AppealCase)
      const decide = (verdictAppealCase: AppealCase) => {
        const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
        mockUpdate.mockResolvedValueOnce(updatedDefendant)

        return givenWhenThen(
          { indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT },
          CaseType.INDICTMENT,
          caseId,
          defendant,
          { verdictAppealCase },
        )
      }

      it('should update the defendant when another defendant appealed', async () => {
        const then = await decide(
          verdictAppealOf([
            {
              eventType: AppealEventType.APPEALED,
              defendantId: uuid(),
              userRole: UserRole.DEFENDER,
              created: new Date(),
            },
          ]),
        )

        expect(then.error).toBeUndefined()
        expect(then.result).toBe(updatedDefendant)
      })

      // A withdrawn appeal is no appeal, for now: the defendant is back with
      // the district court verdict.
      it('should update the defendant when their own appeal was withdrawn', async () => {
        const then = await decide(
          verdictAppealOf([
            {
              eventType: AppealEventType.APPEALED,
              defendantId,
              userRole: UserRole.DEFENDER,
              created: new Date('2026-01-01T10:00:00Z'),
            },
            {
              eventType: AppealEventType.APPEAL_WITHDRAWN,
              defendantId,
              userRole: UserRole.DEFENDER,
              created: new Date('2026-01-02T10:00:00Z'),
            },
          ]),
        )

        expect(then.error).toBeUndefined()
        expect(then.result).toBe(updatedDefendant)
      })

      // Not even without the API asking for the appeal to be filed, which
      // is where filing it would be refused: saved, the decision would say
      // appealed with no appeal behind it.
      it.each([true, undefined])(
        'should reject a decision to appeal regarding them (registerVerdictAppeal: %s)',
        async (registerVerdictAppeal) => {
          const then = await givenWhenThen(
            {
              indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
              registerVerdictAppeal,
            },
            CaseType.INDICTMENT,
            caseId,
            defendant,
            {
              indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
              verdictAppealCase: verdictAppealOf([
                {
                  eventType: AppealEventType.APPEALED,
                  defendantId: uuid(),
                  userRole: UserRole.DEFENDER,
                  created: new Date(),
                },
              ]),
            },
          )

          expect(then.error).toBeInstanceOf(BadRequestException)
          expect(then.error.message).toBe(
            `The prosecution cannot appeal regarding defendant ${defendant.id} once the court of appeals has received the verdict appeal`,
          )
          expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
          expect(mockAppealCaseService.create).not.toHaveBeenCalled()
        },
      )

      it('should reject the update when the defendant appealed themselves', async () => {
        const then = await givenWhenThen(
          { indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT },
          CaseType.INDICTMENT,
          caseId,
          defendant,
          {
            verdictAppealCase: verdictAppealOf([
              {
                eventType: AppealEventType.APPEALED,
                defendantId,
                userRole: UserRole.DEFENDER,
                created: new Date(),
              },
            ]),
          },
        )

        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(mockDefendantRepositoryService.update).not.toHaveBeenCalled()
      })
    },
  )

  describe('review decision changed while the verdict appeal is still with the district court', () => {
    const updatedDefendant = {
      ...defendant,
      indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
    }
    let then: Then

    beforeEach(async () => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValueOnce(updatedDefendant)

      then = await givenWhenThen(
        { indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        {
          verdictAppealCase: {
            appealState: AppealCaseState.APPEALED,
          } as AppealCase,
        },
      )
    })

    it('should update the defendant', () => {
      expect(then.error).toBeUndefined()
      expect(then.result).toBe(updatedDefendant)
    })
  })

  // For the public prosecution the reviewer's decision is the appeal, so the
  // appeal is filed and withdrawn here, in the same transaction as the
  // decision. The API asks for it by setting registerVerdictAppeal; the backend
  // never reads the INDICTMENT_APPEAL feature itself.
  describe('the verdict appeal a review decision comes to', () => {
    const rulingCase = (overrides: Partial<Case> = {}): Partial<Case> => ({
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      ...overrides,
    })

    const appealedVerdictAppealCase = {
      id: uuid(),
      appealState: AppealCaseState.APPEALED,
      appealEventLogs: [
        {
          eventType: AppealEventType.APPEALED,
          defendantId,
          userRole: UserRole.PROSECUTOR,
          created: new Date(),
        },
      ],
    } as AppealCase

    beforeEach(() => {
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockResolvedValue({ ...defendant } as Defendant)
    })

    it('should file an appeal when the decision becomes APPEAL', async () => {
      const then = await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        defendant,
        rulingCase(),
      )

      expect(then.error).toBeUndefined()
      expect(mockAppealCaseService.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: caseId }),
        user,
        undefined,
        transaction,
        { defendantId },
      )
    })

    // The intent is not a defendant field and must never reach the database.
    it('should not write the intent to the defendant', async () => {
      await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        defendant,
        rulingCase(),
      )

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        { indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL },
        { transaction },
      )
    })

    // Without the intent the decision is saved and nothing else happens -
    // exactly as before verdict appeals, which is what an environment with the
    // feature hidden gets.
    it('should file nothing when the intent is absent', async () => {
      await givenWhenThen(
        { indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL },
        CaseType.INDICTMENT,
        caseId,
        defendant,
        rulingCase(),
      )

      expect(mockAppealCaseService.create).not.toHaveBeenCalled()
    })

    // Reconfirming a decision is not an act of review and must not file a
    // second appeal.
    it('should file nothing when the decision did not change', async () => {
      await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        rulingCase(),
      )

      expect(mockAppealCaseService.create).not.toHaveBeenCalled()
    })

    // A fine is appealed as a ruling order, not as a verdict.
    it('should file nothing for a fine', async () => {
      await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        defendant,
        rulingCase({
          indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
        }),
      )

      expect(mockAppealCaseService.create).not.toHaveBeenCalled()
    })

    it('should withdraw the appeal when the decision is taken back', async () => {
      await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        rulingCase({ verdictAppealCase: appealedVerdictAppealCase }),
      )

      expect(
        mockAppealCaseService.withdrawProsecutionVerdictAppeal,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ id: caseId }),
        appealedVerdictAppealCase,
        defendantId,
        user,
        transaction,
      )
    })

    // A decision recorded as APPEAL before verdict appeals were switched on has
    // no appeal case and no event behind it. Withdrawing one that was never
    // filed is refused, so it must not be attempted at all - otherwise every
    // already reviewed case would be stuck on its first change.
    it('should withdraw nothing when no appeal stands for the defendant', async () => {
      const then = await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        rulingCase(),
      )

      expect(then.error).toBeUndefined()
      expect(
        mockAppealCaseService.withdrawProsecutionVerdictAppeal,
      ).not.toHaveBeenCalled()
    })

    // An appeal case exists, but the standing appeal on it is the defendant's
    // own - the prosecution has none to withdraw. The defence side of the same
    // appeal case must never be withdrawn by the prosecution's decision.
    it('should withdraw nothing when only the defence side has appealed', async () => {
      const then = await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        {
          ...defendant,
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
        } as Defendant,
        rulingCase({
          verdictAppealCase: {
            id: uuid(),
            appealState: AppealCaseState.APPEALED,
            appealEventLogs: [
              {
                eventType: AppealEventType.APPEALED,
                defendantId,
                userRole: UserRole.DEFENDER,
                created: new Date(),
              },
            ],
          } as AppealCase,
        }),
      )

      expect(then.error).toBeUndefined()
      expect(
        mockAppealCaseService.withdrawProsecutionVerdictAppeal,
      ).not.toHaveBeenCalled()
    })

    // The appeal is the decision's, so a failure to file it must take the
    // decision down with it rather than leave the two disagreeing.
    it('should fail the whole update when filing the appeal fails', async () => {
      const mockCreate = mockAppealCaseService.create as jest.Mock
      mockCreate.mockRejectedValueOnce(new Error('Some error'))

      const then = await givenWhenThen(
        {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          registerVerdictAppeal: true,
        },
        CaseType.INDICTMENT,
        caseId,
        defendant,
        rulingCase(),
      )

      expect(then.error).toBeInstanceOf(Error)
    })
  })

  // The court of appeals robot was told who the defendant is and who defends
  // them on the verdict appeal when the court registered its case number, so a
  // later change of either is sent again, for a defendant the appeal concerns.
  describe('the defendant or defender on a verdict appeal changes', () => {
    const appealCaseId = uuid()
    const districtDefender = {
      defenderName: 'Héraðsverjandi Prófsson',
      defenderNationalId: '0000000001',
      defenderEmail: 'heradsverjandi@dummy.dd',
      defenderPhoneNumber: '0000001',
      isDefenderChoiceConfirmed: true,
    }
    const existingDefendant = { ...defendant, ...districtDefender } as Defendant
    const prosecutionAppealed = {
      defendantId,
      eventType: AppealEventType.APPEALED,
      userRole: UserRole.PROSECUTOR,
      created: new Date('2026-06-01T10:00:00Z'),
    }
    const verdictAppealCase = (
      appealCaseNumber?: string,
      appealEventLogs: unknown[] = [prosecutionAppealed],
    ) =>
      ({
        id: appealCaseId,
        appealCaseNumber,
        appealState: AppealCaseState.COMPLETED,
        appealEventLogs,
      } as unknown as AppealCase)

    const defendantMessages = () =>
      mockQueuedMessages.filter(
        (message) =>
          message.type === MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
      )

    const update = async (
      defendantUpdate: UpdateDefendantDto,
      appealCaseNumber?: string,
      appealEventLogs?: unknown[],
      before: Defendant = existingDefendant,
    ) => {
      // The service may change the update before it is saved, e.g. taking a
      // confirmation back, so the saved row is built from what it saves.
      const mockUpdate = mockDefendantRepositoryService.update as jest.Mock
      mockUpdate.mockImplementationOnce(
        (_caseId: string, _defendantId: string, saved: UpdateDefendantDto) =>
          Promise.resolve({ ...before, ...saved }),
      )

      return givenWhenThen(
        defendantUpdate,
        CaseType.INDICTMENT,
        uuid(),
        before,
        {
          verdictAppealCase: verdictAppealCase(
            appealCaseNumber,
            appealEventLogs,
          ),
        },
      )
    }

    const appealDefender = {
      appealDefenderName: 'Áfrýjunarverjandi Prófsson',
      appealDefenderNationalId: '0000000002',
      appealDefenderEmail: 'afryjunarverjandi@dummy.dd',
      appealDefenderPhoneNumber: '0000002',
    }
    const withPickedAppealDefender = {
      ...existingDefendant,
      ...appealDefender,
      isAppealDefenderConfirmed: false,
    } as Defendant
    const withConfirmedAppealDefender = {
      ...existingDefendant,
      ...appealDefender,
      isAppealDefenderConfirmed: true,
    } as Defendant
    const withPickedWaiver = {
      ...existingDefendant,
      isAppealDefenderWaived: true,
      isAppealDefenderConfirmed: false,
    } as Defendant

    // A pick is a draft until the court of appeals confirms it.
    it('should send nothing when another appeal defender is picked but not confirmed', async () => {
      const then = await update(
        { appealDefenderName: 'Annar Áfrýjunarverjandi' },
        '100/2026',
      )

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([])
    })

    // Naming someone else takes the confirmation back in the same update.
    it('should send nothing when another appeal defender is picked over a confirmed one', async () => {
      await update(
        {
          appealDefenderName: 'Annar Áfrýjunarverjandi',
          appealDefenderNationalId: '0000000003',
        },
        '100/2026',
        undefined,
        withConfirmedAppealDefender,
      )

      expect(mockDefendantRepositoryService.update).toHaveBeenCalledWith(
        caseId,
        defendantId,
        expect.objectContaining({ isAppealDefenderConfirmed: false }),
        { transaction },
      )
      expect(defendantMessages()).toEqual([])
    })

    // As with the district court, the appeal being over does not stop the
    // update.
    it('should send the defendant when the court of appeals confirms the appeal defender', async () => {
      const then = await update(
        { isAppealDefenderConfirmed: true },
        '100/2026',
        undefined,
        withPickedAppealDefender,
      )

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([
        {
          type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
          user,
          caseId,
          elementId: [appealCaseId, defendantId],
        },
      ])
    })

    it('should send the defendant once when a pick and its confirmation come together', async () => {
      await update(
        { ...appealDefender, isAppealDefenderConfirmed: true },
        '100/2026',
      )

      expect(defendantMessages()).toHaveLength(1)
    })

    it('should send nothing when the confirmation alone is taken back', async () => {
      await update(
        { isAppealDefenderConfirmed: false },
        '100/2026',
        undefined,
        withConfirmedAppealDefender,
      )

      expect(defendantMessages()).toEqual([])
    })

    it('should send nothing when the waiver is ticked but not confirmed', async () => {
      await update({ isAppealDefenderWaived: true }, '100/2026')

      expect(defendantMessages()).toEqual([])
    })

    it('should send the defendant when the waiver is confirmed', async () => {
      await update(
        { isAppealDefenderConfirmed: true },
        '100/2026',
        undefined,
        withPickedWaiver,
      )

      expect(defendantMessages()).toHaveLength(1)
    })

    it.each([
      ['email', { appealDefenderEmail: 'annar@dummy.dd' }],
      ['phone number', { appealDefenderPhoneNumber: '0000003' }],
    ])(
      'should send the defendant when the confirmed appeal defender %s is corrected',
      async (_, change) => {
        await update(change, '100/2026', undefined, withConfirmedAppealDefender)

        expect(defendantMessages()).toHaveLength(1)
      },
    )

    it('should send the defendant when the district court defender it reads through changes', async () => {
      await update({ defenderEmail: 'annar@dummy.dd' }, '100/2026')

      expect(defendantMessages()).toHaveLength(1)
    })

    // Until the court of appeals confirms its own choice, the email names the
    // district court defender.
    it('should send the defendant when the district court defender changes under an unconfirmed pick', async () => {
      await update(
        { defenderEmail: 'annar@dummy.dd' },
        '100/2026',
        undefined,
        withPickedAppealDefender,
      )

      expect(defendantMessages()).toHaveLength(1)
    })

    // The robot is only told of a district court defender the district court
    // has confirmed.
    it('should send nothing when a district court defender that is not confirmed changes', async () => {
      await update({ defenderEmail: 'annar@dummy.dd' }, '100/2026', undefined, {
        ...existingDefendant,
        isDefenderChoiceConfirmed: false,
      } as Defendant)

      expect(defendantMessages()).toEqual([])
    })

    it('should send the defendant when the district court confirms its defender', async () => {
      await update({ isDefenderChoiceConfirmed: true }, '100/2026', undefined, {
        ...existingDefendant,
        isDefenderChoiceConfirmed: false,
      } as Defendant)

      expect(defendantMessages()).toHaveLength(1)
    })

    it('should send nothing when the district court takes its confirmation back', async () => {
      await update({ isDefenderChoiceConfirmed: false }, '100/2026')

      expect(defendantMessages()).toEqual([])
    })

    it('should send nothing when the district court defender changes under a confirmed appeal defender', async () => {
      await update(
        { defenderEmail: 'annar@dummy.dd' },
        '100/2026',
        undefined,
        withConfirmedAppealDefender,
      )

      expect(defendantMessages()).toEqual([])
    })

    it("should send the defendant when the defendant's own name changes", async () => {
      await update({ name: 'Ákærði Annarsson' }, '100/2026')

      expect(defendantMessages()).toHaveLength(1)
    })

    // The court of appeals was never told about a co-defendant the appeal
    // does not concern.
    it('should send nothing for a defendant with no standing appeal on either side', async () => {
      const then = await update(
        { isAppealDefenderConfirmed: true },
        '100/2026',
        [{ ...prosecutionAppealed, defendantId: uuid() }],
        withPickedAppealDefender,
      )

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([])
    })

    // Registering the number sends the defender of the moment.
    it('should send nothing before the court of appeals has a number', async () => {
      const then = await update(
        { isAppealDefenderConfirmed: true },
        undefined,
        undefined,
        withPickedAppealDefender,
      )

      expect(then.error).toBeUndefined()
      expect(defendantMessages()).toEqual([])
    })

    // The district court is still told a confirmed defender, alongside.
    it('should not stop the messages to the district court', async () => {
      await update(
        { isDefenderChoiceConfirmed: true, defenderName: 'Annar Prófsson' },
        '100/2026',
        undefined,
        { ...existingDefendant, isDefenderChoiceConfirmed: false } as Defendant,
      )

      expect(mockQueuedMessages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: MessageType.DELIVERY_TO_COURT_INDICTMENT_DEFENDANT,
          }),
          expect.objectContaining({
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_DEFENDANT,
          }),
        ]),
      )
    })
  })

  describe('defendant update fails', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({}, CaseType.CUSTODY)
    })

    it('should throw Error', () => {
      expect(then.error).toBeInstanceOf(Error)
      expect(then.error.message).toBe('Some error')
    })
  })
})
