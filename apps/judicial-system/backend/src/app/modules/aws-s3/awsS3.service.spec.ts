import { S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

import type { Logger } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import { CaseType } from '@judicial/judicial-system/types'

import { awsS3ModuleConfig } from './awsS3.config'
import { AwsS3Service } from './awsS3.service'

const mockSend = jest.fn().mockResolvedValue({})

jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3')
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockSend })),
  }
})

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn().mockResolvedValue('https://s3.dummy.dd/signed'),
}))

describe('AwsS3Service - copyObject', () => {
  const bucket = 'test-bucket'
  let service: AwsS3Service

  beforeEach(() => {
    mockSend.mockClear()

    service = new AwsS3Service(
      { region: 'eu-west-1', bucket } as ConfigType<typeof awsS3ModuleConfig>,
      { error: jest.fn() } as unknown as Logger,
    )
  })

  it('URL-encodes the CopySource for keys with spaces and non-ASCII characters', async () => {
    const sourceKey = 'caseId/uuid/Dómur snidmat.pdf'
    const destKey = 'newCaseId/uuid2/Dómur snidmat.pdf'

    await service.copyObject(CaseType.INDICTMENT, sourceKey, destKey)

    expect(mockSend).toHaveBeenCalledTimes(1)
    const arg = mockSend.mock.calls[0][0].input

    // The bucket and structural slashes are preserved, but each segment is
    // URL-encoded so the source object resolves (space -> %20, ó -> %C3%B3).
    // Without this, S3 rejects the copy with SignatureDoesNotMatch.
    expect(arg.CopySource).toBe(
      'test-bucket/indictments/caseId/uuid/D%C3%B3mur%20snidmat.pdf',
    )
    expect(arg.CopySource).not.toContain('ó')
    expect(arg.CopySource).not.toContain(' ')

    // The destination is passed via `Key`, which the SDK encodes itself.
    expect(arg.Key).toBe('indictments/newCaseId/uuid2/Dómur snidmat.pdf')
  })

  it('leaves plain ASCII keys structurally intact', async () => {
    await service.copyObject(
      CaseType.INDICTMENT,
      'caseId/uuid/file.pdf',
      'newCaseId/uuid2/file.pdf',
    )

    const arg = mockSend.mock.calls[0][0].input

    expect(arg.CopySource).toBe('test-bucket/indictments/caseId/uuid/file.pdf')
  })
})

describe('AwsS3Service - signed urls for the court robot', () => {
  const config = {
    region: 'eu-west-1',
    bucket: 'test-bucket',
    timeToLiveGet: 5,
    robotTimeToLiveGet: 86400,
  } as ConfigType<typeof awsS3ModuleConfig>
  const mockS3Client = S3Client as unknown as jest.Mock
  const mockGetSignedUrl = getSignedUrl as jest.Mock
  let service: AwsS3Service
  let serviceClient: unknown

  beforeEach(() => {
    mockSend.mockClear()
    mockS3Client.mockClear()
    mockGetSignedUrl.mockClear()

    service = new AwsS3Service(config, {
      error: jest.fn(),
    } as unknown as Logger)
    serviceClient = mockS3Client.mock.results[0].value
  })

  // The robot fetches the document long after the service's own short-lived
  // credentials have rotated, so the link gets its own session.
  it('signs with the robot lifetime and a fresh session', async () => {
    await service.getSignedUrlForRobot(
      CaseType.INDICTMENT,
      'caseId/uuid/file.pdf',
      'file.pdf',
    )

    expect(mockS3Client).toHaveBeenCalledTimes(2)
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      mockS3Client.mock.results[1].value,
      expect.objectContaining({
        input: expect.objectContaining({
          Bucket: 'test-bucket',
          Key: 'indictments/caseId/uuid/file.pdf',
        }),
      }),
      { expiresIn: 86400 },
    )
    expect(mockGetSignedUrl.mock.calls[0][0]).not.toBe(serviceClient)
  })

  it('signs an ordinary download with the short lifetime on the shared session', async () => {
    await service.getSignedUrl(CaseType.INDICTMENT, 'caseId/uuid/file.pdf')

    expect(mockS3Client).toHaveBeenCalledTimes(1)
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      serviceClient,
      expect.anything(),
      { expiresIn: 5 },
    )
  })

  it('signs a confirmed copy for the robot the same way', async () => {
    // The confirmed copy already exists.
    mockSend.mockResolvedValueOnce({})

    await service.getConfirmedIndictmentCaseSignedUrl(
      CaseType.INDICTMENT,
      'caseId/uuid/file.pdf',
      false,
      jest.fn(),
      'file.pdf',
      true,
    )

    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      mockS3Client.mock.results[1].value,
      expect.objectContaining({
        input: expect.objectContaining({
          Key: 'indictments/caseId/uuid/confirmed/file.pdf',
        }),
      }),
      { expiresIn: 86400 },
    )
  })

  it('signs a confirmed copy for a user download as before', async () => {
    mockSend.mockResolvedValueOnce({})

    await service.getConfirmedIndictmentCaseSignedUrl(
      CaseType.INDICTMENT,
      'caseId/uuid/file.pdf',
      false,
      jest.fn(),
      'file.pdf',
    )

    expect(mockS3Client).toHaveBeenCalledTimes(1)
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      serviceClient,
      expect.anything(),
      { expiresIn: 5 },
    )
  })
})
