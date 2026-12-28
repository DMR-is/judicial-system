import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import {
  CaseType,
  DefendantEventType,
  type User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from '../createTestingCaseModule'

import { nowFactory } from '../../../../factories'
import { randomDate } from '../../../../test'
import { Case, CaseRepositoryService } from '../../../repository'

jest.mock('../../../../factories')
interface Then {
  result: Case
  error: Error
}

type GivenWhenThen = (
  caseId: string,
  theCase: Case,
  user?: User,
) => Promise<Then>

describe('LimitedAccessCaseController - Get by id', () => {
  const openedBeforeDate = randomDate()
  const openedNowDate = randomDate()
  const caseId = uuid()
  const defaultUser = { id: uuid() } as User

  let mockCaseRepositoryService: CaseRepositoryService
  let mockRecordOpenedByDefender: jest.Mock
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const {
      sequelize,
      caseRepositoryService,
      defendantEventLogRepositoryService,
      limitedAccessCaseController,
    } = await createTestingCaseModule()

    mockRecordOpenedByDefender =
      defendantEventLogRepositoryService.recordOpenedByDefender as jest.Mock

    const updatedCase = {
      id: caseId,
      openedByDefender: openedNowDate,
    } as Case

    const mockTransaction = sequelize.transaction as jest.Mock
    const transaction = {} as Transaction
    mockTransaction.mockImplementationOnce(
      (fn: (transaction: Transaction) => unknown) => fn(transaction),
    )

    const mockToday = nowFactory as jest.Mock
    mockToday.mockReturnValueOnce(openedNowDate)
    mockCaseRepositoryService = caseRepositoryService
    const mockUpdate = mockCaseRepositoryService.update as jest.Mock
    mockUpdate.mockResolvedValue(updatedCase)
    const mockFindLimitedAccessById =
      mockCaseRepositoryService.findLimitedAccessById as jest.Mock
    mockFindLimitedAccessById.mockResolvedValue(updatedCase)

    givenWhenThen = async (
      caseId: string,
      theCase: Case,
      user = defaultUser,
    ) => {
      const then = {} as Then

      try {
        then.result = await limitedAccessCaseController.getById(
          caseId,
          theCase,
          user,
        )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('case exists', () => {
    const theCase = {
      id: caseId,
      openedByDefender: openedBeforeDate,
    } as Case

    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, theCase)
    })

    it('should return the case', () => {
      expect(then.result).toBe(theCase)
      expect(mockCaseRepositoryService.update).toHaveBeenCalledTimes(0)
    })
  })

  describe('case read by a defence user', () => {
    const nationalId = '0000000001'
    const otherNationalId = '0000000002'
    const user = {
      ...defaultUser,
      role: UserRole.DEFENDER,
      nationalId,
    } as User

    const defendant = (
      id: string,
      defenderNationalId: string,
      openedByNationalIds: string[] = [],
    ) => ({
      id,
      defenderNationalId,
      eventLogs: openedByNationalIds.map((openedByNationalId) => ({
        eventType: DefendantEventType.OPENED_BY_DEFENDER,
        nationalId: openedByNationalId,
        created: openedBeforeDate,
      })),
    })

    it.each([
      {
        description: 'the first opening, only for the defendant they defend',
        type: CaseType.CUSTODY,
        openedByDefender: undefined,
        defendants: [
          defendant('own', nationalId),
          defendant('other', otherNationalId),
        ],
        recordedFor: ['own'],
        setsCaseTimestamp: true,
      },
      {
        description: 'their opening after another defender has opened',
        type: CaseType.SEARCH_WARRANT,
        openedByDefender: openedBeforeDate,
        defendants: [
          defendant('own', nationalId),
          defendant('other', otherNationalId, [otherNationalId]),
        ],
        recordedFor: ['own'],
        setsCaseTimestamp: false,
      },
      {
        description: 'only the opening that is missing',
        type: CaseType.CUSTODY,
        openedByDefender: openedBeforeDate,
        defendants: [
          defendant('opened', nationalId, [nationalId]),
          defendant('added', nationalId),
        ],
        recordedFor: ['added'],
        setsCaseTimestamp: false,
      },
      {
        description: 'the opening of a defender who replaced one who opened',
        type: CaseType.CUSTODY,
        openedByDefender: openedBeforeDate,
        defendants: [defendant('own', nationalId, [otherNationalId])],
        recordedFor: ['own'],
        setsCaseTimestamp: false,
      },
      {
        description: 'nothing on a repeat visit',
        type: CaseType.CUSTODY,
        openedByDefender: openedBeforeDate,
        defendants: [defendant('own', nationalId, [nationalId])],
        recordedFor: undefined,
        setsCaseTimestamp: false,
      },
      {
        description: "only the case timestamp for a victim's lawyer",
        type: CaseType.CUSTODY,
        openedByDefender: undefined,
        defendants: [defendant('other', otherNationalId)],
        recordedFor: undefined,
        setsCaseTimestamp: true,
      },
      {
        description: 'only the case timestamp in an indictment case',
        type: CaseType.INDICTMENT,
        openedByDefender: undefined,
        defendants: [defendant('own', nationalId)],
        recordedFor: undefined,
        setsCaseTimestamp: true,
      },
    ])(
      'should record $description',
      async ({
        type,
        openedByDefender,
        defendants,
        recordedFor,
        setsCaseTimestamp,
      }) => {
        const theCase = {
          id: caseId,
          type,
          openedByDefender,
          defendants,
        } as unknown as Case

        const then = await givenWhenThen(caseId, theCase, user)

        expect(then.error).toBeUndefined()
        expect(
          mockRecordOpenedByDefender.mock.calls.map(
            ([, defendantIds]) => defendantIds,
          ),
        ).toEqual(recordedFor ? [recordedFor] : [])
        expect(
          (mockCaseRepositoryService.update as jest.Mock).mock.calls.map(
            ([, update]) => update,
          ),
        ).toEqual(
          setsCaseTimestamp ? [{ openedByDefender: openedNowDate }] : [],
        )
      },
    )
  })
})
