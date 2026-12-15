import { v4 as uuid } from 'uuid'

import { type Logger } from '@judicial/logging'

import {
  AppealCaseType,
  AppealEventType,
  CaseFileCategory,
  CaseState,
  CaseType,
  User,
} from '@judicial/judicial-system/types'

import { createTestingFileModule } from '../createTestingFileModule'

import { nowFactory } from '../../../../factories'
import { AwsS3Service } from '../../../aws-s3'
import { CourtService } from '../../../court'
import { AppealCase, AppealEventLog, Case, CaseFile } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result: DeliverResponse
  error: Error
}

describe('InternalFileController - Deliver case file to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const appealCaseId = uuid()
  const appealCaseNumber = uuid()
  const caseFileId = uuid()
  const key = uuid()
  const category: CaseFileCategory =
    CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT
  const name = uuid()
  const created = nowFactory()
  const url = uuid()
  const caseFile = {
    id: caseFileId,
    caseId,
    created,
    category,
    name,
    key,
    isKeyAccessible: true,
  } as CaseFile
  const theCase = {
    id: caseId,
    type: CaseType.CUSTODY,
    caseFiles: [caseFile],
  } as Case
  const appealCase = {
    id: appealCaseId,
    appealType: AppealCaseType.RULING,
    appealCaseNumber,
  } as AppealCase

  let mockAwsS3Service: AwsS3Service
  let mockCourtService: CourtService
  let mockLogger: Logger
  let deliver: (
    deliveredCase: Case,
    deliveredFile: CaseFile,
    deliveredAppealCase: AppealCase,
  ) => Promise<DeliverResponse>
  let givenWhenThen: (deliveredAppealCase?: AppealCase) => Promise<Then>

  beforeEach(async () => {
    const { awsS3Service, courtService, internalFileController, logger } =
      await createTestingFileModule()

    deliver = (deliveredCase, deliveredFile, deliveredAppealCase) =>
      internalFileController.deliverCaseFileToCourtOfAppeals(
        deliveredCase.id,
        deliveredAppealCase.id,
        deliveredFile.id,
        deliveredCase,
        deliveredAppealCase,
        deliveredFile,
        { user },
      )

    mockAwsS3Service = awsS3Service
    mockCourtService = courtService
    mockLogger = logger

    const mockObjectExists = mockAwsS3Service.objectExists as jest.Mock
    mockObjectExists.mockResolvedValueOnce(true)
    const mockGetSignedUrl = mockAwsS3Service.getSignedUrlForRobot as jest.Mock
    mockGetSignedUrl.mockResolvedValue(url)
    const mockUpdateAppealCaseWithFile =
      mockCourtService.updateAppealCaseWithFile as jest.Mock
    mockUpdateAppealCaseWithFile.mockResolvedValue(uuid())

    givenWhenThen = async (deliveredAppealCase = appealCase) => {
      const then = {} as Then

      await internalFileController
        .deliverCaseFileToCourtOfAppeals(
          caseId,
          appealCaseId,
          caseFileId,
          theCase,
          deliveredAppealCase,
          caseFile,
          { user },
        )
        .then((result) => (then.result = result))
        .catch((error) => (then.error = error))

      return then
    }
  })

  describe('case file delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen()
    })

    it('should return success', () => {
      expect(mockAwsS3Service.objectExists).toHaveBeenCalledWith(
        theCase.type,
        key,
      )
      expect(mockAwsS3Service.getSignedUrlForRobot).toHaveBeenCalledWith(
        theCase.type,
        key,
        name,
      )
      expect(mockAwsS3Service.getSignedUrl).not.toHaveBeenCalled()
      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        caseFileId,
        AppealCaseType.RULING,
        appealCaseNumber,
        category,
        name,
        url,
        created,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('case file of a verdict appeal delivered', () => {
    let then: Then

    beforeEach(async () => {
      then = await givenWhenThen({
        ...appealCase,
        appealType: AppealCaseType.VERDICT,
      } as AppealCase)
    })

    it('should tell the robot the file is of a verdict appeal', () => {
      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        caseFileId,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        category,
        name,
        url,
        created,
      )
      expect(then.result).toEqual({ delivered: true })
    })
  })

  describe('robot email fails', () => {
    let then: Then

    beforeEach(async () => {
      const mockUpdateAppealCaseWithFile =
        mockCourtService.updateAppealCaseWithFile as jest.Mock
      mockUpdateAppealCaseWithFile.mockRejectedValueOnce(
        new Error('Some error'),
      )

      then = await givenWhenThen()
    })

    it('should return failure', () => {
      expect(then.error).toBeUndefined()
      expect(then.result).toEqual({ delivered: false })
    })
  })

  // A verdict appeal statement, and what was filed with it, was sent to the
  // court of appeals when its party filed it, not when it was uploaded.
  describe('verdict appeal statement delivered', () => {
    const defendantId = uuid()
    const filed = new Date(created.getTime() + 60 * 60 * 1000)
    const statement = {
      id: uuid(),
      caseId,
      created,
      category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
      name,
      key,
      defendantId,
      isKeyAccessible: true,
    } as CaseFile
    const indictmentCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      caseFiles: [statement],
    } as Case
    const verdictAppeal = (appealEventLogs: AppealEventLog[]) =>
      ({
        ...appealCase,
        appealType: AppealCaseType.VERDICT,
        appealEventLogs,
      } as AppealCase)

    it('should tell the robot when the party filed the statement', async () => {
      const result = await deliver(
        indictmentCase,
        statement,
        verdictAppeal([
          {
            eventType: AppealEventType.APPEAL_STATEMENT_SENT,
            defendantId,
            created: filed,
          } as AppealEventLog,
        ]),
      )

      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        statement.id,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
        name,
        url,
        filed,
      )
      expect(mockLogger.error).not.toHaveBeenCalled()
      expect(result).toEqual({ delivered: true })
    })

    it('should send the upload time and log an error when the party has not filed', async () => {
      const result = await deliver(indictmentCase, statement, verdictAppeal([]))

      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        statement.id,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
        name,
        url,
        created,
      )
      expect(mockLogger.error).toHaveBeenCalledTimes(1)
      expect(result).toEqual({ delivered: true })
    })
  })

  // The prosecution's appeal case file names no party and has no filing event:
  // it was sent when it was uploaded, whatever the appeal's statements have
  // recorded.
  describe('prosecution verdict appeal case file delivered', () => {
    const prosecutionCaseFile = {
      id: uuid(),
      caseId,
      created,
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
      name,
      key,
      isKeyAccessible: true,
    } as CaseFile

    it('should tell the robot the upload time and the category', async () => {
      const result = await deliver(
        {
          id: caseId,
          type: CaseType.INDICTMENT,
          caseFiles: [prosecutionCaseFile],
        } as Case,
        prosecutionCaseFile,
        {
          ...appealCase,
          appealType: AppealCaseType.VERDICT,
          appealEventLogs: [
            {
              eventType: AppealEventType.APPEAL_STATEMENT_SENT,
              created: new Date(created.getTime() + 60 * 60 * 1000),
            } as AppealEventLog,
          ],
        } as AppealCase,
      )

      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        prosecutionCaseFile.id,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
        name,
        url,
        created,
      )
      expect(mockLogger.error).not.toHaveBeenCalled()
      expect(result).toEqual({ delivered: true })
    })
  })

  // The verdict of a completed indictment case is served as its confirmed
  // (stamped) copy, with a link the robot can still open later.
  describe('confirmed verdict of an indictment case delivered', () => {
    const verdict = {
      id: uuid(),
      caseId,
      created,
      category: CaseFileCategory.RULING,
      name: 'domur.pdf',
      key: uuid(),
      hash: 'frozen-hash',
      isKeyAccessible: true,
    } as CaseFile
    const indictmentCase = {
      id: caseId,
      type: CaseType.INDICTMENT,
      state: CaseState.COMPLETED,
      caseFiles: [verdict],
    } as Case
    let result: DeliverResponse

    beforeEach(async () => {
      ;(
        mockAwsS3Service.getConfirmedIndictmentCaseSignedUrl as jest.Mock
      ).mockResolvedValueOnce(url)

      result = await deliver(indictmentCase, verdict, {
        ...appealCase,
        appealType: AppealCaseType.VERDICT,
      } as AppealCase)
    })

    it('should ask for the confirmed copy signed for the robot', () => {
      expect(
        mockAwsS3Service.getConfirmedIndictmentCaseSignedUrl,
      ).toHaveBeenCalledWith(
        CaseType.INDICTMENT,
        verdict.key,
        false,
        expect.any(Function),
        'domur.pdf',
        true,
      )
      expect(mockAwsS3Service.getSignedUrlForRobot).not.toHaveBeenCalled()
      expect(mockCourtService.updateAppealCaseWithFile).toHaveBeenCalledWith(
        user,
        caseId,
        verdict.id,
        AppealCaseType.VERDICT,
        appealCaseNumber,
        CaseFileCategory.RULING,
        'domur.pdf',
        url,
        created,
      )
      expect(result).toEqual({ delivered: true })
    })
  })
})
