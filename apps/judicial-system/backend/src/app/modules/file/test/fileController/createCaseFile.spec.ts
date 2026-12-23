import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { BadRequestException, ForbiddenException } from '@nestjs/common'

import { Message, MessageType } from '@judicial/judicial-system/message'
import {
  AppealCaseState,
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
  CaseFileState,
  CaseOrigin,
  indictmentCases,
  InstitutionType,
  investigationCases,
  restrictionCases,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import { createTestingFileModule } from '../createTestingFileModule'

import { getOrCreateTransaction } from '../../../../middleware'
import { randomDate, runInRequestContext } from '../../../../test'
import {
  AppealCaseRepositoryService,
  Case,
  CaseFile,
  CaseFileRepositoryService,
} from '../../../repository'
import { CreateFileDto } from '../../dto/createFile.dto'
import { CreateFile } from '../../file.service'

interface Then {
  result: CaseFile
  error: Error
}

type GivenWhenThen = (
  caseId: string,
  createCaseFile: CreateFile,
  theCase: Case,
) => Promise<Then>

describe('FileController - Create case file', () => {
  const user = { id: uuid() } as User

  let mockQueuedMessages: Message[]
  let mockCaseFileRepositoryService: CaseFileRepositoryService
  let mockAppealCaseRepositoryService: AppealCaseRepositoryService
  let mockTransaction: jest.Mock
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen
  let createCaseFileAs: (
    caseId: string,
    createCaseFile: CreateFile,
    theCase: Case,
    actingUser: User,
  ) => Promise<Then>
  let createDefendantCaseFileAs: (
    caseId: string,
    defendantId: string,
    createCaseFile: CreateFileDto,
    theCase: Case,
    actingUser: User,
  ) => Promise<Then>

  beforeEach(async () => {
    const {
      queuedMessagesAfterCommit,
      sequelize,
      caseFileRepositoryService,
      appealCaseRepositoryService,
      fileController,
    } = await createTestingFileModule()

    mockQueuedMessages = queuedMessagesAfterCommit
    mockCaseFileRepositoryService = caseFileRepositoryService
    mockAppealCaseRepositoryService = appealCaseRepositoryService

    mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    // The route is guarded by CaseExistsForUpdateGuard, so the request
    // transaction is already open - and holding a lock on this case row - by
    // the time the handler runs. Guards do not execute in controller unit
    // tests, so the request context and that transaction are set up here
    // instead.
    createCaseFileAs = async (
      caseId: string,
      createCaseFile: CreateFile,
      theCase: Case,
      actingUser: User,
    ): Promise<Then> => {
      const then = {} as Then

      try {
        then.result = await runInRequestContext(async () => {
          await getOrCreateTransaction(sequelize)

          return fileController.createCaseFile(
            caseId,
            actingUser,
            theCase,
            createCaseFile,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }

    createDefendantCaseFileAs = async (
      caseId: string,
      defendantId: string,
      createCaseFile: CreateFileDto,
      theCase: Case,
      actingUser: User,
    ): Promise<Then> => {
      const then = {} as Then

      try {
        then.result = await runInRequestContext(async () => {
          await getOrCreateTransaction(sequelize)

          return fileController.createDefendantCaseFile(
            caseId,
            defendantId,
            actingUser,
            theCase,
            createCaseFile,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }

    givenWhenThen = (caseId, createCaseFile, theCase) =>
      createCaseFileAs(caseId, createCaseFile, theCase, user)
  })

  // Once, by the stand-in for the guard above. A second call would be the
  // handler opening a transaction of its own, which would block on the
  // guard's row lock and deadlock the request.
  const expectTheGuardsTransactionOnly = () =>
    expect(mockTransaction).toHaveBeenCalledTimes(1)

  describe.each([...restrictionCases, ...investigationCases])(
    'case file created for %s case',
    (type) => {
      const caseId = uuid()
      const appealCaseId = uuid()
      const theCase = {
        id: caseId,
        type,
        appealCase: { id: appealCaseId, appealCaseNumber: uuid() },
      } as Case
      const uuId = uuid()
      const createCaseFile: CreateFileDto = {
        type: 'text/plain',
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
        category: CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT_CASE_FILE,
      }
      const fileId = uuid()
      const timeStamp = randomDate()
      const caseFile = {
        type: 'text/plain',
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
        category: CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT_CASE_FILE,
        id: fileId,
        created: timeStamp,
        modified: timeStamp,
      }
      let then: Then

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce(caseFile)

        then = await givenWhenThen(caseId, createCaseFile, theCase)
      })

      it('should create a case file', () => {
        expectTheGuardsTransactionOnly()
        expect(mockCaseFileRepositoryService.create).toHaveBeenCalledWith(
          caseId,
          {
            type: 'text/plain',
            state: CaseFileState.STORED_IN_RVG,
            key: `${caseId}/${uuId}/test.txt`,
            size: 99,
            category: CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT_CASE_FILE,
            name: 'test.txt',
            userGeneratedFilename: 'test.txt',
          },
          { transaction },
        )
        expect(mockQueuedMessages).toEqual([
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
            user,
            caseId,
            elementId: [appealCaseId, fileId],
          },
        ])
        expect(then.result).toBe(caseFile)
      })
    },
  )

  describe.each(indictmentCases)('case file created for %s case', (type) => {
    const caseId = uuid()
    const theCase = { id: caseId, type } as Case
    const uuId = uuid()
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
    }
    const fileId = uuid()
    const timeStamp = randomDate()
    const caseFile = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
      id: fileId,
      created: timeStamp,
      modified: timeStamp,
    }
    let then: Then

    beforeEach(async () => {
      const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
      mockCreate.mockResolvedValueOnce(caseFile)

      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should create a case file', () => {
      expectTheGuardsTransactionOnly()
      expect(mockCaseFileRepositoryService.create).toHaveBeenCalledWith(
        caseId,
        {
          type: 'text/plain',
          state: CaseFileState.STORED_IN_RVG,
          key: `${caseId}/${uuId}/test.txt`,
          size: 99,
          name: 'test.txt',
          userGeneratedFilename: 'test.txt',
        },
        { transaction },
      )
      expect(then.result).toBe(caseFile)
    })
  })

  describe.each([...restrictionCases, ...investigationCases])(
    'uncategorized case file created for ordered %s case',
    (type) => {
      const caseId = uuid()
      const theCase = { id: caseId, type } as Case
      const uuId = uuid()
      const createCaseFile: CreateFileDto = {
        type: 'text/plain',
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
      }
      const fileId = uuid()
      const timeStamp = randomDate()
      const caseFile = {
        type: 'text/plain',
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
        id: fileId,
        created: timeStamp,
        modified: timeStamp,
      }
      let then: Then

      beforeEach(async () => {
        const mockGetNextOrderWithinChapterForUpdate =
          mockCaseFileRepositoryService.getNextOrderWithinChapterForUpdate as jest.Mock
        mockGetNextOrderWithinChapterForUpdate.mockResolvedValueOnce(3)

        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce(caseFile)

        then = await givenWhenThen(caseId, createCaseFile, theCase)
      })

      it('should append orderWithinChapter after existing ordered files', () => {
        expect(
          mockCaseFileRepositoryService.getNextOrderWithinChapterForUpdate,
        ).toHaveBeenCalledWith(caseId, { transaction })
        expect(mockCaseFileRepositoryService.create).toHaveBeenCalledWith(
          caseId,
          expect.objectContaining({ orderWithinChapter: 3 }),
          { transaction },
        )
        expect(then.result).toBe(caseFile)
      })
    },
  )

  describe.each(indictmentCases)(
    'additional case file created for %s case',
    (type) => {
      const caseId = uuid()
      const theCase = {
        id: caseId,
        type,
        origin: CaseOrigin.LOKE,
        courtCaseNumber: uuid(),
      } as Case
      const uuId = uuid()
      const createCaseFile: CreateFileDto = {
        type: 'text/plain',
        category: CaseFileCategory.PROSECUTOR_CASE_FILE,
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
      }
      const fileId = uuid()
      const timeStamp = randomDate()
      const caseFile = {
        type: 'text/plain',
        category: CaseFileCategory.PROSECUTOR_CASE_FILE,
        key: `${caseId}/${uuId}/test.txt`,
        size: 99,
        id: fileId,
        created: timeStamp,
        modified: timeStamp,
      }

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce(caseFile)

        await givenWhenThen(caseId, createCaseFile, theCase)
      })

      it('should deliver the file to court and police', () => {
        expect(mockQueuedMessages).toEqual([
          {
            type: MessageType.DELIVERY_TO_POLICE_CASE_FILE,
            user,
            caseId,
            elementId: fileId,
          },
          {
            type: MessageType.DELIVERY_TO_COURT_CASE_FILE,
            user,
            caseId,
            elementId: fileId,
          },
        ])
      })
    },
  )

  describe('court case file created by non-court user', () => {
    const caseId = uuid()
    const theCase = { id: caseId, type: indictmentCases[0] } as Case
    const uuId = uuid()
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
      category: CaseFileCategory.COURT_CASE_FILE,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should forbid creation', () => {
      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('court case file created by district court user', () => {
    const caseId = uuid()
    const theCase = {
      id: caseId,
      type: indictmentCases[0],
    } as Case
    const uuId = uuid()
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
      category: CaseFileCategory.COURT_CASE_FILE,
      fileRepresentative: 'Dómari',
    }
    const fileId = uuid()
    const caseFile = {
      ...createCaseFile,
      id: fileId,
      name: 'test.txt',
      userGeneratedFilename: 'test.txt',
      state: CaseFileState.STORED_IN_RVG,
      category: CaseFileCategory.COURT_CASE_FILE,
    }
    let then: Then

    beforeEach(async () => {
      const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
      mockCreate.mockResolvedValueOnce(caseFile)

      then = await createCaseFileAs(caseId, createCaseFile, theCase, {
        id: uuid(),
        role: UserRole.DISTRICT_COURT_JUDGE,
        institution: { type: InstitutionType.DISTRICT_COURT },
      } as User)
    })

    it('should create a court case file', () => {
      expect(then.error).toBeUndefined()
      expect(then.result).toBe(caseFile)
    })
  })

  describe('verdict appeal ruling', () => {
    const caseId = uuid()
    const theCase = {
      id: caseId,
      type: indictmentCases[0],
      verdictAppealCase: { id: uuid() },
    } as Case
    const createCaseFile: CreateFileDto = {
      type: 'application/pdf',
      key: `${caseId}/${uuid()}/test.pdf`,
      size: 99,
      category: CaseFileCategory.VERDICT_APPEAL_RULING,
    }
    const courtOfAppealsUser = {
      id: uuid(),
      role: UserRole.COURT_OF_APPEALS_ASSISTANT,
      institution: { type: InstitutionType.COURT_OF_APPEALS },
    } as User

    describe.each([
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
      [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
      [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT],
    ])('created by %s at %s', (role, type) => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(caseId, createCaseFile, theCase, {
          id: uuid(),
          role,
          institution: { type },
        } as User)
      })

      it('should forbid creation', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe('created by a court of appeals user', () => {
      const caseFile = {
        ...createCaseFile,
        id: uuid(),
        name: 'test.pdf',
        state: CaseFileState.STORED_IN_RVG,
      }
      let then: Then

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce(caseFile)

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          theCase,
          courtOfAppealsUser,
        )
      })

      it('should create the file', () => {
        expect(then.error).toBeUndefined()
        expect(then.result).toBe(caseFile)
      })

      it('should not queue any messages', () => {
        expect(mockQueuedMessages).toEqual([])
      })
    })

    describe('created once the verdict appeal is confirmed', () => {
      const verdictAppealCaseId = uuid()
      let then: Then

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce({
          ...createCaseFile,
          id: uuid(),
          name: 'test.pdf',
          state: CaseFileState.STORED_IN_RVG,
        })

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          {
            ...theCase,
            verdictAppealCase: {
              id: verdictAppealCaseId,
              appealType: AppealCaseType.VERDICT,
              appealState: AppealCaseState.READY_TO_COMPLETE,
              appealCaseNumber: '1/2026',
            },
          } as Case,
          courtOfAppealsUser,
        )
      })

      // The court can still replace its document after confirming the appeal,
      // and then has to confirm the appeal again.
      it('should create the case file and take the confirmation back', () => {
        expect(then.error).toBeUndefined()
        expect(mockCaseFileRepositoryService.create).toHaveBeenCalled()
        expect(mockAppealCaseRepositoryService.update).toHaveBeenCalledWith(
          verdictAppealCaseId,
          { appealState: AppealCaseState.RECEIVED },
          { transaction },
        )
        expect(
          mockCaseFileRepositoryService.clearHashesForCaseAndCategory,
        ).toHaveBeenCalledWith(caseId, CaseFileCategory.VERDICT_APPEAL_RULING, {
          transaction,
        })
      })

      it('should not queue any messages', () => {
        expect(mockQueuedMessages).toEqual([])
      })
    })

    describe.each([AppealCaseState.APPEALED])(
      'created when the verdict appeal is %s',
      (appealState) => {
        let then: Then

        beforeEach(async () => {
          const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
          mockCreate.mockResolvedValueOnce({
            ...createCaseFile,
            id: uuid(),
            name: 'test.pdf',
            state: CaseFileState.STORED_IN_RVG,
          })

          then = await createCaseFileAs(
            caseId,
            createCaseFile,
            {
              ...theCase,
              verdictAppealCase: {
                id: uuid(),
                appealType: AppealCaseType.VERDICT,
                appealState,
              },
            } as Case,
            courtOfAppealsUser,
          )
        })

        it('should create the case file and leave the appeal in its state', () => {
          expect(then.error).toBeUndefined()
          expect(mockCaseFileRepositoryService.create).toHaveBeenCalled()
          expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
          expect(
            mockCaseFileRepositoryService.clearHashesForCaseAndCategory,
          ).not.toHaveBeenCalled()
        })
      },
    )

    describe('another category created once the verdict appeal is confirmed', () => {
      let then: Then

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce({
          id: uuid(),
          category: CaseFileCategory.COURT_CASE_FILE,
          state: CaseFileState.STORED_IN_RVG,
        })

        then = await createCaseFileAs(
          caseId,
          {
            ...createCaseFile,
            category: CaseFileCategory.APPEAL_COURT_RECORD,
          },
          {
            ...theCase,
            verdictAppealCase: {
              id: uuid(),
              appealType: AppealCaseType.VERDICT,
              appealState: AppealCaseState.READY_TO_COMPLETE,
            },
          } as Case,
          courtOfAppealsUser,
        )
      })

      it('should leave the appeal confirmed', () => {
        expect(then.error).toBeUndefined()
        expect(mockAppealCaseRepositoryService.update).not.toHaveBeenCalled()
        expect(
          mockCaseFileRepositoryService.clearHashesForCaseAndCategory,
        ).not.toHaveBeenCalled()
      })
    })

    // Once the outcome has been released, the court's document is part of it.
    describe('created once the verdict appeal is completed', () => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          {
            ...theCase,
            verdictAppealCase: {
              id: uuid(),
              appealState: AppealCaseState.COMPLETED,
            },
          } as Case,
          courtOfAppealsUser,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe('created on a case without a verdict appeal', () => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          { id: caseId, type: indictmentCases[0] } as Case,
          courtOfAppealsUser,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })
  })

  describe('malformed key', () => {
    const caseId = uuid()
    const theCase = { id: caseId } as Case
    const uuId = `-${uuid()}`
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should throw bad gateway exception', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `${caseId}/${uuId}/test.txt is not a valid key for case ${caseId}`,
      )
    })
  })

  describe('key segment after the case id is not a uuid', () => {
    const caseId = uuid()
    const theCase = { id: caseId } as Case
    const segment = 'x'.repeat(36)
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${segment}/test.txt`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should throw bad request exception', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `${caseId}/${segment}/test.txt is not a valid key for case ${caseId}`,
      )
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('key has no file name', () => {
    const caseId = uuid()
    const theCase = { id: caseId } as Case
    const key = `${caseId}/${uuid()}/`
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should throw bad request exception', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `${key} is not a valid key for case ${caseId}`,
      )
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('key already belongs to a case file', () => {
    const caseId = uuid()
    const theCase = { id: caseId } as Case
    const key = `${caseId}/${uuid()}/test.txt`
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      const mockExists =
        mockCaseFileRepositoryService.existsLiveByKey as jest.Mock
      mockExists.mockResolvedValueOnce(true)

      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should look the key up in the transaction the guard opened', () => {
      expect(
        mockCaseFileRepositoryService.existsLiveByKey,
      ).toHaveBeenCalledWith(key, { transaction })
    })

    it('should throw bad request exception without creating a case file', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `${key} already belongs to a case file and cannot be registered again`,
      )
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('database insert fails', () => {
    const caseId = uuid()
    const theCase = { id: caseId } as Case
    const uuId = uuid()
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      key: `${caseId}/${uuId}/test.txt`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
      mockCreate.mockRejectedValueOnce(new Error('Some error'))

      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should throw error', () => {
      expect(then.error).toBeInstanceOf(Error)
      expect(then.error.message).toBe('Some error')
    })
  })

  describe('verdict appeal statement with rulingFileId', () => {
    const caseId = uuid()
    const rulingFileId = uuid()
    const defendantId = uuid()
    const openDeadline = new Date()
    openDeadline.setDate(openDeadline.getDate() + 14)
    const theCase = {
      id: caseId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [{ defendantId, deadline: openDeadline }],
        appealEventLogs: [],
      },
    } as Case
    const uuId = uuid()
    const createCaseFile: CreateFile = {
      type: 'text/plain',
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuId}/statement.pdf`,
      size: 99,
      rulingFileId,
    }
    let then: Then

    beforeEach(async () => {
      then = await createDefendantCaseFileAs(
        caseId,
        defendantId,
        createCaseFile,
        theCase,
        user,
      )
    })

    it('should reject the ruling order reference', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Verdict appeal file ${createCaseFile.key} cannot reference a ruling order`,
      )
    })
  })

  describe('verdict appeal statement on a completed verdict appeal', () => {
    const caseId = uuid()
    const theCase = {
      id: caseId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.COMPLETED,
      },
    } as Case
    const uuId = uuid()
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuId}/statement.pdf`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should reject the upload', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Cannot upload a verdict appeal statement when the verdict appeal of case ${caseId} is missing, completed, or withdrawn`,
      )
    })
  })

  describe('verdict appeal statement after the party has filed', () => {
    const caseId = uuid()
    const defendantId = uuid()
    const openDeadline = new Date()
    openDeadline.setDate(openDeadline.getDate() + 14)
    const theCase = {
      id: caseId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [{ defendantId, deadline: openDeadline }],
        appealEventLogs: [
          {
            eventType: AppealEventType.APPEAL_STATEMENT_SENT,
            defendantId,
          },
        ],
      },
    } as Case
    const createCaseFile: CreateFile = {
      type: 'text/plain',
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuid()}/statement.pdf`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await createDefendantCaseFileAs(
        caseId,
        defendantId,
        createCaseFile,
        theCase,
        user,
      )
    })

    it('should reject the upload', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Cannot upload a verdict appeal statement after case ${caseId} party has already filed`,
      )
    })
  })

  describe('verdict appeal statement after the deadline has expired', () => {
    const caseId = uuid()
    const defendantId = uuid()
    const theCase = {
      id: caseId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [{ defendantId, deadline: new Date('2020-01-01') }],
        appealEventLogs: [],
      },
    } as Case
    const createCaseFile: CreateFile = {
      type: 'text/plain',
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuid()}/statement.pdf`,
      size: 99,
    }
    const caseFile = {
      ...createCaseFile,
      id: uuid(),
      state: CaseFileState.STORED_IN_RVG,
      defendantId,
    }
    let then: Then

    beforeEach(async () => {
      const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
      mockCreate.mockResolvedValueOnce(caseFile)

      then = await createDefendantCaseFileAs(
        caseId,
        defendantId,
        createCaseFile,
        theCase,
        user,
      )
    })

    it('should allow the upload', () => {
      expect(then.error).toBeUndefined()
      expect(mockCaseFileRepositoryService.create).toHaveBeenCalled()
    })
  })

  describe('verdict appeal defence statement without a party id', () => {
    const caseId = uuid()
    const openDeadline = new Date()
    openDeadline.setDate(openDeadline.getDate() + 14)
    const theCase = {
      id: caseId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [{ deadline: openDeadline }],
        appealEventLogs: [],
      },
    } as Case
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuid()}/statement.pdf`,
      size: 99,
    }
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, createCaseFile, theCase)
    })

    it('should reject the unscoped defence upload', () => {
      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(then.error.message).toBe(
        `Verdict appeal defence statement files for case ${caseId} require exactly one of defendantId or civilClaimantId`,
      )
    })
  })

  describe('prosecution verdict appeal case file', () => {
    const caseId = uuid()
    const verdictAppealCaseId = uuid()
    const openVerdictAppeal = {
      id: verdictAppealCaseId,
      appealType: AppealCaseType.VERDICT,
      appealState: AppealCaseState.RECEIVED,
      appealSummonses: [{ id: uuid(), sentToCourtOfAppealsDate: new Date() }],
    }
    const createCaseFile: CreateFileDto = {
      type: 'application/pdf',
      key: `${caseId}/${uuid()}/gogn.pdf`,
      size: 99,
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    }
    const publicProsecutorStaff = {
      id: uuid(),
      role: UserRole.PUBLIC_PROSECUTOR_STAFF,
      institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
    } as User
    const caseFile = {
      ...createCaseFile,
      id: uuid(),
      name: 'gogn.pdf',
      state: CaseFileState.STORED_IN_RVG,
    }

    const mockCreateOnce = () =>
      (mockCaseFileRepositoryService.create as jest.Mock).mockResolvedValueOnce(
        caseFile,
      )

    describe.each([
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
      [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
      [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS],
    ])('created by %s at %s', (role, type) => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          {
            id: caseId,
            type: indictmentCases[0],
            verdictAppealCase: openVerdictAppeal,
          } as Case,
          { id: uuid(), role, institution: { type } } as User,
        )
      })

      it('should forbid creation', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
        expect(mockQueuedMessages).toEqual([])
      })
    })

    describe.each([
      ['no verdict appeal', undefined],
      [
        'a withdrawn verdict appeal',
        { ...openVerdictAppeal, appealState: AppealCaseState.WITHDRAWN },
      ],
      [
        'a completed verdict appeal',
        { ...openVerdictAppeal, appealState: AppealCaseState.COMPLETED },
      ],
      [
        'a verdict appeal without an appeal summons',
        { ...openVerdictAppeal, appealSummonses: [] },
      ],
      [
        'a verdict appeal whose appeal summons has not been sent',
        { ...openVerdictAppeal, appealSummonses: [{ id: uuid() }] },
      ],
    ])('created on a case with %s', (_, verdictAppealCase) => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          { id: caseId, type: indictmentCases[0], verdictAppealCase } as Case,
          publicProsecutorStaff,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(then.error.message).toBe(
          `Cannot upload a prosecution verdict appeal case file when the verdict appeal of case ${caseId} is missing, completed, or withdrawn, or has no appeal summons sent to the court of appeals`,
        )
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe.each([
      ['a ruling order', { rulingFileId: uuid() }],
      // The generic route's body names no party, but the object it is given
      // reaches the service as it is.
      ['a defendant', { defendantId: uuid() }],
      ['a civil claimant', { civilClaimantId: uuid() }],
    ])('created naming %s', (_, party) => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          { ...createCaseFile, ...party },
          {
            id: caseId,
            type: indictmentCases[0],
            verdictAppealCase: openVerdictAppeal,
          } as Case,
          publicProsecutorStaff,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(then.error.message).toBe(
          `Prosecution verdict appeal case files for case ${caseId} must not name a defendant, civil claimant or ruling order`,
        )
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe('created by public prosecutor staff before the court of appeals has a case number', () => {
      let then: Then

      beforeEach(async () => {
        mockCreateOnce()

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          {
            id: caseId,
            type: indictmentCases[0],
            verdictAppealCase: openVerdictAppeal,
          } as Case,
          publicProsecutorStaff,
        )
      })

      it('should not queue any messages', () => {
        expect(then.error).toBeUndefined()
        expect(mockQueuedMessages).toEqual([])
      })
    })

    describe('created by public prosecutor staff once the court of appeals has a case number', () => {
      let then: Then

      beforeEach(async () => {
        mockCreateOnce()

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          {
            id: caseId,
            type: indictmentCases[0],
            // A ruling appeal of the same case must not be the one delivered
            // to.
            appealCase: { id: uuid(), appealCaseNumber: '100/2026' },
            verdictAppealCase: {
              ...openVerdictAppeal,
              appealCaseNumber: '555/2026',
            },
          } as Case,
          publicProsecutorStaff,
        )
      })

      it('should create the file and deliver it to the court of appeals', () => {
        expect(then.error).toBeUndefined()
        expect(then.result).toBe(caseFile)
        expect(mockQueuedMessages).toEqual([
          {
            type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
            user: publicProsecutorStaff,
            caseId,
            elementId: [verdictAppealCaseId, caseFile.id],
          },
        ])
      })
    })
  })

  describe('verdict appeal additional file', () => {
    const caseId = uuid()
    const appealProsecutor = {
      id: uuid(),
      role: UserRole.PROSECUTOR,
      institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
    } as User
    const registeredVerdictAppeal = {
      id: uuid(),
      appealType: AppealCaseType.VERDICT,
      appealState: AppealCaseState.RECEIVED,
      appealCaseNumber: '555/2026',
    }
    const prosecutionFile: CreateFileDto = {
      type: 'application/pdf',
      key: `${caseId}/${uuid()}/vidbot.pdf`,
      size: 99,
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE,
    }
    const defenceFile: CreateFile = {
      ...prosecutionFile,
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_ADDITIONAL_FILE,
      defendantId: uuid(),
    }
    const caseFile = {
      ...prosecutionFile,
      id: uuid(),
      name: 'vidbot.pdf',
      state: CaseFileState.STORED_IN_RVG,
    }
    const caseWith = (verdictAppealCase?: unknown) =>
      ({
        id: caseId,
        type: indictmentCases[0],
        appealProsecutorId: appealProsecutor.id,
        verdictAppealCase,
      } as Case)

    it.each([
      ['the prosecution', prosecutionFile, appealProsecutor],
      ['a defendant', defenceFile, { id: uuid() } as User],
      [
        'a civil claimant',
        { ...defenceFile, defendantId: undefined, civilClaimantId: uuid() },
        { id: uuid() } as User,
      ],
    ])(
      'should create a file of %s and deliver it nowhere',
      async (_, createFile, actingUser) => {
        ;(
          mockCaseFileRepositoryService.create as jest.Mock
        ).mockResolvedValueOnce(caseFile)

        const then = await createCaseFileAs(
          caseId,
          createFile,
          caseWith(registeredVerdictAppeal),
          actingUser,
        )

        expect(then.error).toBeUndefined()
        expect(then.result).toBe(caseFile)
        expect(mockQueuedMessages).toEqual([])
      },
    )

    it.each([
      ['no verdict appeal', undefined],
      [
        'a completed verdict appeal',
        { ...registeredVerdictAppeal, appealState: AppealCaseState.COMPLETED },
      ],
    ])('should refuse a file on a case with %s', async (_, verdictAppeal) => {
      const then = await createCaseFileAs(
        caseId,
        defenceFile,
        caseWith(verdictAppeal),
        { id: uuid() } as User,
      )

      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })

    it("should forbid the prosecution's file to anyone but the appeal prosecutor", async () => {
      const then = await createCaseFileAs(
        caseId,
        prosecutionFile,
        caseWith(registeredVerdictAppeal),
        { ...appealProsecutor, id: uuid() } as User,
      )

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })

    it("should refuse the prosecution's file before the court of appeals has registered its case number", async () => {
      const then = await createCaseFileAs(
        caseId,
        prosecutionFile,
        caseWith({ ...registeredVerdictAppeal, appealCaseNumber: undefined }),
        appealProsecutor,
      )

      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })

    it.each([
      [
        "the prosecution's file naming a defendant",
        { ...prosecutionFile, defendantId: uuid() },
      ],
      [
        "the prosecution's file naming a ruling order",
        { ...prosecutionFile, rulingFileId: uuid() },
      ],
      // The generic route names no party, so a defence file sent through it
      // is refused here: only the party routes check the advocate.
      [
        "the defence's file naming no party",
        { ...defenceFile, defendantId: undefined },
      ],
      [
        "the defence's file naming two parties",
        { ...defenceFile, civilClaimantId: uuid() },
      ],
    ])('should refuse %s', async (_, createFile) => {
      const then = await createCaseFileAs(
        caseId,
        createFile,
        caseWith(registeredVerdictAppeal),
        appealProsecutor,
      )

      expect(then.error).toBeInstanceOf(BadRequestException)
      expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
    })
  })

  describe('district court verdict appeal case file', () => {
    const caseId = uuid()
    const openVerdictAppeal = {
      id: uuid(),
      appealType: AppealCaseType.VERDICT,
      appealState: AppealCaseState.RECEIVED,
      sentAppealSummonses: [{ id: uuid() }],
    }
    const createCaseFile: CreateFileDto = {
      type: 'application/pdf',
      key: `${caseId}/${uuid()}/thingbok.pdf`,
      size: 99,
      category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
    }
    const districtCourtJudge = {
      id: uuid(),
      role: UserRole.DISTRICT_COURT_JUDGE,
      institution: { type: InstitutionType.DISTRICT_COURT },
    } as User
    const caseWith = (verdictAppealCase?: object) =>
      ({ id: caseId, type: indictmentCases[0], verdictAppealCase } as Case)

    describe('created on a case with a withdrawn verdict appeal', () => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          caseWith({
            ...openVerdictAppeal,
            appealState: AppealCaseState.WITHDRAWN,
          }),
          districtCourtJudge,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(then.error.message).toBe(
          `Cannot upload a district court verdict appeal case file when the verdict appeal of case ${caseId} is missing, completed or withdrawn, or no appeal summons has been sent to the court of appeals`,
        )
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe.each([
      ['a ruling order', { rulingFileId: uuid() }],
      ['a defendant', { defendantId: uuid() }],
      ['a civil claimant', { civilClaimantId: uuid() }],
    ])('created naming %s', (_, party) => {
      let then: Then

      beforeEach(async () => {
        then = await createCaseFileAs(
          caseId,
          { ...createCaseFile, ...party },
          caseWith(openVerdictAppeal),
          districtCourtJudge,
        )
      })

      it('should refuse creation', () => {
        expect(then.error).toBeInstanceOf(BadRequestException)
        expect(then.error.message).toBe(
          `District court verdict appeal case files for case ${caseId} must not name a defendant, civil claimant or ruling order`,
        )
        expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
      })
    })

    describe('created by the district court on an open appeal with a sent summons', () => {
      const caseFile = {
        ...createCaseFile,
        id: uuid(),
        name: 'thingbok.pdf',
        state: CaseFileState.STORED_IN_RVG,
      }
      let then: Then

      beforeEach(async () => {
        ;(
          mockCaseFileRepositoryService.create as jest.Mock
        ).mockResolvedValueOnce(caseFile)

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          caseWith(openVerdictAppeal),
          districtCourtJudge,
        )
      })

      it('should create the file and deliver it nowhere', () => {
        expect(then.error).toBeUndefined()
        expect(then.result).toBe(caseFile)
        expect(mockQueuedMessages).toEqual([])
      })
    })
  })

  describe('prosecution verdict appeal statement upload', () => {
    const caseId = uuid()
    const appealProsecutorId = uuid()
    const reviewerId = uuid()
    const openDeadline = new Date()
    openDeadline.setDate(openDeadline.getDate() + 14)
    const theCase = {
      id: caseId,
      appealProsecutorId,
      indictmentReviewerId: reviewerId,
      verdictAppealCase: {
        id: uuid(),
        appealType: AppealCaseType.VERDICT,
        appealState: AppealCaseState.RECEIVED,
        statementDeadlines: [{ deadline: openDeadline }],
        appealEventLogs: [],
      },
    } as Case
    const createCaseFile: CreateFileDto = {
      type: 'text/plain',
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
      key: `${caseId}/${uuid()}/statement.pdf`,
      size: 99,
    }
    const publicProsecutionOffice = {
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    }

    describe.each([
      [
        'the appeal prosecutor',
        {
          id: appealProsecutorId,
          role: UserRole.PROSECUTOR,
          institution: publicProsecutionOffice,
        },
        true,
      ],
      [
        'the court of appeals',
        {
          id: uuid(),
          role: UserRole.COURT_OF_APPEALS_ASSISTANT,
          institution: { type: InstitutionType.COURT_OF_APPEALS },
        },
        true,
      ],
      // The reviewer does not argue the appeal, so does not file its
      // statement.
      [
        'the case reviewer',
        {
          id: reviewerId,
          role: UserRole.PROSECUTOR,
          institution: publicProsecutionOffice,
        },
        false,
      ],
    ])('uploaded by %s', (_, actingUser, isAllowed) => {
      let then: Then

      beforeEach(async () => {
        const mockCreate = mockCaseFileRepositoryService.create as jest.Mock
        mockCreate.mockResolvedValueOnce({
          ...createCaseFile,
          id: uuid(),
          state: CaseFileState.STORED_IN_RVG,
        })

        then = await createCaseFileAs(
          caseId,
          createCaseFile,
          theCase,
          actingUser as User,
        )
      })

      if (isAllowed) {
        it('should allow the upload', () => {
          expect(then.error).toBeUndefined()
          expect(mockCaseFileRepositoryService.create).toHaveBeenCalled()
        })
      } else {
        it('should forbid the upload', () => {
          expect(then.error).toBeInstanceOf(ForbiddenException)
          expect(then.error.message).toBe(
            `Only the appeal prosecutor can upload the prosecution verdict appeal statement for case ${caseId}`,
          )
          expect(mockCaseFileRepositoryService.create).not.toHaveBeenCalled()
        })
      }
    })
  })
})
