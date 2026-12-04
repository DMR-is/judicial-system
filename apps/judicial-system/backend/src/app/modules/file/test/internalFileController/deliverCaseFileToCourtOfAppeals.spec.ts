import { v4 as uuid } from 'uuid'

import { type ConfigType } from '@judicial/nest/config'

import {
  AppealCaseType,
  CaseFileCategory,
  CaseType,
  User,
} from '@judicial/judicial-system/types'

import { createTestingFileModule } from '../createTestingFileModule'

import { nowFactory } from '../../../../factories'
import { AwsS3Service } from '../../../aws-s3'
import { CourtService } from '../../../court'
import { AppealCase, Case, CaseFile } from '../../../repository'
import { fileModuleConfig } from '../../file.config'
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
  let mockFileConfig: ConfigType<typeof fileModuleConfig>
  let givenWhenThen: (deliveredAppealCase?: AppealCase) => Promise<Then>

  beforeEach(async () => {
    const { awsS3Service, courtService, fileConfig, internalFileController } =
      await createTestingFileModule()

    mockAwsS3Service = awsS3Service
    mockCourtService = courtService
    mockFileConfig = fileConfig

    const mockObjectExists = mockAwsS3Service.objectExists as jest.Mock
    mockObjectExists.mockResolvedValueOnce(true)
    const mockGetSignedUrl = mockAwsS3Service.getSignedUrl as jest.Mock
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
      expect(mockAwsS3Service.getSignedUrl).toHaveBeenCalledWith(
        theCase.type,
        key,
        mockFileConfig.robotS3TimeToLiveGet,
        true,
        name,
      )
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
})
