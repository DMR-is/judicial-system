import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import type { Logger } from '@judicial/logging'

import { getOrCreateTransaction } from '../../../../middleware'
import { runInRequestContext } from '../../../../test'
import { AwsS3Service } from '../../../aws-s3'
import { PoliceService } from '../../../police/police.service'
import {
  Case,
  CaseFileRepositoryService,
  CourtDocumentRepositoryService,
  PoliceDigitalCaseFileRepositoryService,
} from '../../../repository'
import { CriminalRecordService } from '../../criminalRecord.service'
import { FileController } from '../../file.controller'
import { FileService } from '../../file.service'
import { DeleteFileResponse } from '../../models/deleteFile.response'
import { PoliceDigitalCaseFileService } from '../../policeDigitalCaseFiles/policeDigitalCaseFile.service'

interface Then {
  result: DeleteFileResponse
  error: Error
}

type GivenWhenThen = (fileId: string, theCase: Case) => Promise<Then>

// The controller is wired to the real PoliceDigitalCaseFileService over a
// stubbed repository, so that the spec follows the transaction from the
// handler all the way to the delete. A delete that left it behind would run
// outside the request transaction, on a second pool connection, while the
// request holds the lock on the case row.
describe('FileController - Delete police digital case file', () => {
  let mockPoliceDigitalCaseFileRepositoryService: jest.Mocked<PoliceDigitalCaseFileRepositoryService>
  let mockTransaction: jest.Mock
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen

  beforeEach(() => {
    mockPoliceDigitalCaseFileRepositoryService = {
      delete: jest.fn(),
    } as unknown as jest.Mocked<PoliceDigitalCaseFileRepositoryService>

    transaction = {} as Transaction
    mockTransaction = jest.fn().mockResolvedValue(transaction)
    const sequelize = { transaction: mockTransaction } as unknown as Sequelize
    const logger = { debug: jest.fn(), error: jest.fn() } as unknown as Logger

    const fileController = new FileController(
      {} as FileService,
      {} as CriminalRecordService,
      new PoliceDigitalCaseFileService(
        mockPoliceDigitalCaseFileRepositoryService,
        {} as CourtDocumentRepositoryService,
        {} as CaseFileRepositoryService,
        {} as PoliceService,
        {} as AwsS3Service,
        sequelize,
        logger,
      ),
      sequelize,
      logger,
    )

    givenWhenThen = async (fileId: string, theCase: Case): Promise<Then> => {
      const then = {} as Then

      // The route is guarded by CaseExistsForUpdateGuard, so the request
      // transaction is already open - and holding a lock on the case row in
      // the url - by the time the handler runs. Guards do not execute in
      // controller unit tests, so the request context and that transaction
      // are set up here instead.
      try {
        then.result = await runInRequestContext(async () => {
          await getOrCreateTransaction(sequelize)

          return fileController.deletePoliceDigitalCaseFile(fileId, theCase)
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe.each([true, false])('entry deleted: %s', (success) => {
    // By the time the handler runs the interceptor has replaced the case in
    // the url with the original ancestor, which is the case the entry is on.
    const fileId = uuid()
    const theCase = { id: uuid() } as Case
    let then: Then

    beforeEach(async () => {
      mockPoliceDigitalCaseFileRepositoryService.delete.mockResolvedValueOnce(
        success,
      )

      then = await givenWhenThen(fileId, theCase)
    })

    it('should delete from the resolved case in the transaction the guard opened', () => {
      expect(
        mockPoliceDigitalCaseFileRepositoryService.delete,
      ).toHaveBeenCalledWith(theCase.id, fileId, { transaction })
      // Once, by the stand-in for the guard above - the handler opens none.
      expect(mockTransaction).toHaveBeenCalledTimes(1)
    })

    it('should report what the repository reported', () => {
      expect(then.result).toEqual({ success })
    })
  })

  describe('delete fails', () => {
    const error = new Error('Some error')
    let then: Then

    beforeEach(async () => {
      mockPoliceDigitalCaseFileRepositoryService.delete.mockRejectedValueOnce(
        error,
      )

      then = await givenWhenThen(uuid(), { id: uuid() } as Case)
    })

    it('should surface the error', () => {
      expect(then.error).toBe(error)
    })
  })
})
