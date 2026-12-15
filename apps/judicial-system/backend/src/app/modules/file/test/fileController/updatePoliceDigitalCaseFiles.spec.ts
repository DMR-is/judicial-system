import { Transaction } from 'sequelize'
import { v4 as uuid } from 'uuid'

import { createTestingFileModule } from '../createTestingFileModule'

import { getOrCreateTransaction } from '../../../../middleware'
import { runInRequestContext } from '../../../../test'
import { Case } from '../../../repository'
import { UpdatePoliceDigitalCaseFilesDto } from '../../dto/updatePoliceDigitalCaseFiles.dto'
import { PoliceDigitalCaseFileService } from '../../policeDigitalCaseFiles/policeDigitalCaseFile.service'

interface Then {
  result: object
  error: Error
}

type GivenWhenThen = (
  caseId: string,
  theCase: Case,
  updateDto: UpdatePoliceDigitalCaseFilesDto,
) => Promise<Then>

describe('FileController - Update police digital case files', () => {
  let mockPoliceDigitalCaseFileService: PoliceDigitalCaseFileService
  let mockTransaction: jest.Mock
  let transaction: Transaction
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const { sequelize, policeDigitalCaseFileService, fileController } =
      await createTestingFileModule()

    mockPoliceDigitalCaseFileService = policeDigitalCaseFileService
    mockTransaction = sequelize.transaction as jest.Mock
    transaction = {} as Transaction
    mockTransaction.mockResolvedValue(transaction)

    givenWhenThen = async (
      caseId: string,
      theCase: Case,
      updateDto: UpdatePoliceDigitalCaseFilesDto,
    ): Promise<Then> => {
      const then = {} as Then

      // The route is guarded by CaseExistsForUpdateGuard, so the request
      // transaction is already open - and holding a lock on the case row in
      // the url - by the time the handler runs. Guards do not execute in
      // controller unit tests, so the request context and that transaction
      // are set up here instead.
      try {
        then.result = await runInRequestContext(async () => {
          await getOrCreateTransaction(sequelize)

          return fileController.updatePoliceDigitalCaseFiles(
            caseId,
            theCase,
            updateDto,
          )
        })
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe('orders updated', () => {
    const caseId = uuid()
    const theCase = { id: uuid() } as Case
    const updateDto = {
      files: [{ id: uuid(), orderWithinChapter: 2 }],
    } as UpdatePoliceDigitalCaseFilesDto
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen(caseId, theCase, updateDto)
    })

    it('should update the resolved case, not the one in the url', () => {
      expect(
        mockPoliceDigitalCaseFileService.updatePoliceDigitalCaseFileOrders,
      ).toHaveBeenCalledWith(theCase.id, updateDto.files, transaction)
      expect(then.result).toEqual({})
    })

    it('should update in the transaction the guard opened', () => {
      // Once, by the stand-in for the guard above. A second call would be the
      // handler opening a transaction of its own, which takes a second pool
      // connection while the request holds the lock on the case row.
      expect(mockTransaction).toHaveBeenCalledTimes(1)
    })
  })

  describe('update fails', () => {
    const error = new Error('Some error')
    let then: Then

    beforeEach(async () => {
      const mockUpdate =
        mockPoliceDigitalCaseFileService.updatePoliceDigitalCaseFileOrders as jest.Mock
      mockUpdate.mockRejectedValueOnce(error)

      then = await givenWhenThen(
        uuid(),
        { id: uuid() } as Case,
        {
          files: [{ id: uuid(), orderWithinChapter: 1 }],
        } as UpdatePoliceDigitalCaseFilesDto,
      )
    })

    it('should surface the error', () => {
      expect(then.error).toBe(error)
    })
  })
})
