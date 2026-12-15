import { Sequelize } from 'sequelize-typescript'

import type { Logger } from '@judicial/logging'

import { CaseState, CaseType, type User } from '@judicial/judicial-system/types'

import * as formatterModule from '../../../../formatters'
import { AwsS3Service } from '../../../aws-s3'
import { PoliceService } from '../../../police/police.service'
import {
  CaseFile,
  CaseFileRepositoryService,
  CourtDocumentRepositoryService,
  PoliceDigitalCaseFileRepositoryService,
} from '../../../repository'
import { PoliceDigitalCaseFileService } from '../../policeDigitalCaseFiles/policeDigitalCaseFile.service'

const caseId = 'case-1'
const policeCaseNumber = '007-2024-1234'
const policeDigitalFileId = 'digital-file-1'

const makePoliceSystemDigitalCaseFile = () => ({
  id: policeDigitalFileId,
  policeCaseNumber,
  policeExternalVendorId: 'vendor-1',
  name: 'digital-file-name',
  displayDate: new Date('2026-05-07T00:00:00.000Z'),
})

const makeStoredPoliceDigitalCaseFile = () => ({
  id: 'stored-1',
  caseId,
  policeCaseNumber,
  policeDigitalFileId,
  policeExternalVendorId: 'vendor-1',
  name: 'digital-file-name',
  displayDate: new Date('2026-05-07T00:00:00.000Z'),
})

describe('PoliceDigitalCaseFileService - syncAndGetPoliceDigitalCaseFiles', () => {
  let policeDigitalCaseFileRepositoryService: jest.Mocked<PoliceDigitalCaseFileRepositoryService>
  let courtDocumentRepositoryService: jest.Mocked<CourtDocumentRepositoryService>
  let policeService: jest.Mocked<PoliceService>
  let awsS3Service: jest.Mocked<AwsS3Service>
  let caseFileRepositoryService: jest.Mocked<CaseFileRepositoryService>
  let sequelize: jest.Mocked<Sequelize>
  let logger: Logger
  let service: PoliceDigitalCaseFileService

  beforeEach(() => {
    policeDigitalCaseFileRepositoryService = {
      findByCaseId: jest.fn(),
      create: jest.fn(),
    } as unknown as jest.Mocked<PoliceDigitalCaseFileRepositoryService>

    policeService = {
      getAllPoliceSystemDigitalCaseFiles: jest.fn(),
    } as unknown as jest.Mocked<PoliceService>

    courtDocumentRepositoryService = {
      create: jest.fn(),
    } as unknown as jest.Mocked<CourtDocumentRepositoryService>

    awsS3Service = {
      putObject: jest.fn(),
    } as unknown as jest.Mocked<AwsS3Service>

    caseFileRepositoryService = {
      findByCaseAndPoliceFileId: jest.fn(),
      create: jest.fn(),
    } as unknown as jest.Mocked<CaseFileRepositoryService>

    sequelize = {
      transaction: jest.fn(),
    } as unknown as jest.Mocked<Sequelize>

    logger = {
      debug: jest.fn(),
      error: jest.fn(),
    } as unknown as Logger

    service = new PoliceDigitalCaseFileService(
      policeDigitalCaseFileRepositoryService,
      courtDocumentRepositoryService,
      caseFileRepositoryService,
      policeService,
      awsS3Service,
      sequelize,
      logger,
    )
    ;(sequelize.transaction as jest.Mock).mockImplementation(
      async (callback: (transaction: unknown) => Promise<void>) =>
        callback({} as unknown),
    )
  })

  it('does not create metadata case files before court connection', async () => {
    policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
      makePoliceSystemDigitalCaseFile() as never,
    ])
    policeDigitalCaseFileRepositoryService.findByCaseId
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeStoredPoliceDigitalCaseFile() as never])

    policeDigitalCaseFileRepositoryService.create.mockResolvedValueOnce(
      makeStoredPoliceDigitalCaseFile() as never,
    )

    await service.syncAndGetPoliceDigitalCaseFiles(
      caseId,
      CaseType.INDICTMENT,
      CaseState.DRAFT,
      undefined,
      true,
      'Prosecutor Name',
      [policeCaseNumber],
      { nationalId: '0000000000' } as User,
    )

    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenNthCalledWith(1, caseId)
    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenNthCalledWith(2, caseId)
    expect(policeDigitalCaseFileRepositoryService.create).toHaveBeenCalledTimes(
      1,
    )
    expect(
      caseFileRepositoryService.findByCaseAndPoliceFileId,
    ).not.toHaveBeenCalled()
    expect(caseFileRepositoryService.create).not.toHaveBeenCalled()
    expect(courtDocumentRepositoryService.create).not.toHaveBeenCalled()
    expect(awsS3Service.putObject).not.toHaveBeenCalled()
  })

  it('creates metadata case files after court connection and submission', async () => {
    const createDigitalCaseFileMetadataPdfSpy = jest
      .spyOn(formatterModule, 'createDigitalCaseFileMetadataPdf')
      .mockResolvedValueOnce(Buffer.from('mock-pdf'))

    policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
      makePoliceSystemDigitalCaseFile() as never,
    ])
    policeDigitalCaseFileRepositoryService.findByCaseId
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeStoredPoliceDigitalCaseFile() as never])

    policeDigitalCaseFileRepositoryService.create.mockResolvedValueOnce(
      makeStoredPoliceDigitalCaseFile() as never,
    )
    caseFileRepositoryService.findByCaseAndPoliceFileId.mockResolvedValueOnce(
      null,
    )
    caseFileRepositoryService.create.mockResolvedValueOnce({
      id: 'metadata-file-1',
      userGeneratedFilename: 'digital-file-name',
      name: 'digital-file-name.pdf',
    } as CaseFile)
    awsS3Service.putObject.mockResolvedValueOnce('ok')

    await service.syncAndGetPoliceDigitalCaseFiles(
      caseId,
      CaseType.INDICTMENT,
      CaseState.SUBMITTED,
      'R-2026-1234',
      true,
      'Prosecutor Name',
      [policeCaseNumber],
      { nationalId: '0000000000' } as User,
    )

    expect(policeDigitalCaseFileRepositoryService.create).toHaveBeenCalledTimes(
      1,
    )
    expect(createDigitalCaseFileMetadataPdfSpy).toHaveBeenCalledTimes(1)
    expect(
      caseFileRepositoryService.findByCaseAndPoliceFileId,
    ).toHaveBeenCalledTimes(1)
    // A plain read: it runs ahead of the upload, before there is a
    // transaction to read in.
    expect(
      caseFileRepositoryService.findByCaseAndPoliceFileId,
    ).toHaveBeenCalledWith(caseId, policeDigitalFileId)
    expect(caseFileRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(courtDocumentRepositoryService.create).toHaveBeenCalledTimes(1)
    expect(awsS3Service.putObject).toHaveBeenCalledTimes(1)
  })

  it('does not create metadata case files for non-indictment cases', async () => {
    policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
      makePoliceSystemDigitalCaseFile() as never,
    ])
    policeDigitalCaseFileRepositoryService.findByCaseId
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeStoredPoliceDigitalCaseFile() as never])

    policeDigitalCaseFileRepositoryService.create.mockResolvedValueOnce(
      makeStoredPoliceDigitalCaseFile() as never,
    )

    await service.syncAndGetPoliceDigitalCaseFiles(
      caseId,
      CaseType.CUSTODY,
      CaseState.SUBMITTED,
      'R-2026-1234',
      true,
      'Prosecutor Name',
      [policeCaseNumber],
      { nationalId: '0000000000' } as User,
    )

    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenNthCalledWith(1, caseId)
    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenNthCalledWith(2, caseId)
    expect(policeDigitalCaseFileRepositoryService.create).toHaveBeenCalledTimes(
      1,
    )
    expect(
      caseFileRepositoryService.findByCaseAndPoliceFileId,
    ).not.toHaveBeenCalled()
    expect(caseFileRepositoryService.create).not.toHaveBeenCalled()
    expect(courtDocumentRepositoryService.create).not.toHaveBeenCalled()
    expect(awsS3Service.putObject).not.toHaveBeenCalled()
  })

  it('does not re-read the stored files when nothing is created', async () => {
    policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
      makePoliceSystemDigitalCaseFile() as never,
    ])
    policeDigitalCaseFileRepositoryService.findByCaseId.mockResolvedValueOnce([
      makeStoredPoliceDigitalCaseFile() as never,
    ])

    const result = await service.syncAndGetPoliceDigitalCaseFiles(
      caseId,
      CaseType.INDICTMENT,
      CaseState.DRAFT,
      undefined,
      true,
      'Prosecutor Name',
      [policeCaseNumber],
      { nationalId: '0000000000' } as User,
    )

    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenCalledTimes(1)
    expect(
      policeDigitalCaseFileRepositoryService.findByCaseId,
    ).toHaveBeenCalledWith(caseId)
    expect(policeDigitalCaseFileRepositoryService.create).not.toHaveBeenCalled()
    expect(result).toEqual([
      expect.objectContaining({
        id: 'stored-1',
        policeDigitalFileId,
        isDeletable: false,
        isNew: false,
      }),
    ])
  })

  it('truncates long names and uses a short metadata key', async () => {
    const longName = 'n'.repeat(300)
    const createDigitalCaseFileMetadataPdfSpy = jest
      .spyOn(formatterModule, 'createDigitalCaseFileMetadataPdf')
      .mockResolvedValueOnce(Buffer.from('mock-pdf'))

    policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
      {
        ...makePoliceSystemDigitalCaseFile(),
        name: longName,
      } as never,
    ])
    policeDigitalCaseFileRepositoryService.findByCaseId
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          ...makeStoredPoliceDigitalCaseFile(),
          name: longName.slice(0, 255),
        } as never,
      ])

    policeDigitalCaseFileRepositoryService.create.mockResolvedValueOnce({
      ...makeStoredPoliceDigitalCaseFile(),
      name: longName.slice(0, 255),
    } as never)
    caseFileRepositoryService.findByCaseAndPoliceFileId.mockResolvedValueOnce(
      null,
    )
    caseFileRepositoryService.create.mockResolvedValueOnce({
      id: 'metadata-file-1',
      userGeneratedFilename: longName.slice(0, 255),
      name: `${longName.slice(0, 251)}.pdf`,
    } as CaseFile)
    awsS3Service.putObject.mockResolvedValueOnce('ok')

    await service.syncAndGetPoliceDigitalCaseFiles(
      caseId,
      CaseType.INDICTMENT,
      CaseState.SUBMITTED,
      'R-2026-1234',
      true,
      'Prosecutor Name',
      [policeCaseNumber],
      { nationalId: '0000000000' } as User,
    )

    expect(policeDigitalCaseFileRepositoryService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: longName.slice(0, 255),
      }),
      expect.anything(),
    )
    expect(createDigitalCaseFileMetadataPdfSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: longName.slice(0, 255),
      }),
    )
    expect(caseFileRepositoryService.create).toHaveBeenCalledWith(
      caseId,
      expect.objectContaining({
        name: `${longName.slice(0, 251)}.pdf`,
        userGeneratedFilename: longName.slice(0, 255),
        key: expect.stringMatching(
          new RegExp(`^${caseId}/[0-9a-f-]+/metadata\\.pdf$`),
        ),
      }),
      expect.anything(),
    )
    expect(awsS3Service.putObject).toHaveBeenCalledWith(
      CaseType.INDICTMENT,
      expect.stringMatching(
        new RegExp(`^${caseId}/[0-9a-f-]+/metadata\\.pdf$`),
      ),
      expect.any(Buffer),
    )
  })

  // The transaction's inserts hold a key share lock on the case row, which
  // every locking case read waits on, so nothing outside the database is
  // awaited while it is open: the metadata pdfs are uploaded first.
  describe('metadata upload and the transaction', () => {
    const otherPoliceDigitalFileId = 'digital-file-2'
    const transaction = { id: 'transaction' }
    let events: string[]

    const sync = () =>
      service.syncAndGetPoliceDigitalCaseFiles(
        caseId,
        CaseType.INDICTMENT,
        CaseState.SUBMITTED,
        'R-2026-1234',
        true,
        'Prosecutor Name',
        [policeCaseNumber],
        { nationalId: '0000000000' } as User,
      )

    afterEach(() => {
      jest.restoreAllMocks()
    })

    beforeEach(() => {
      events = []

      jest
        .spyOn(formatterModule, 'createDigitalCaseFileMetadataPdf')
        .mockResolvedValue(Buffer.from('mock-pdf'))

      policeService.getAllPoliceSystemDigitalCaseFiles.mockResolvedValueOnce([
        makePoliceSystemDigitalCaseFile() as never,
        {
          ...makePoliceSystemDigitalCaseFile(),
          id: otherPoliceDigitalFileId,
        } as never,
      ])
      policeDigitalCaseFileRepositoryService.findByCaseId.mockResolvedValue([])
      caseFileRepositoryService.findByCaseAndPoliceFileId.mockResolvedValue(
        null,
      )
      caseFileRepositoryService.create.mockImplementation(
        async (_caseId, caseFile) => caseFile as CaseFile,
      )

      // Each upload takes a few turns of the event loop, so an upload that is
      // still in flight when the transaction opens shows up in the order.
      awsS3Service.putObject.mockImplementation(async () => {
        events.push('upload started')
        await new Promise((resolve) => setTimeout(resolve, 5))
        events.push('upload finished')

        return 'ok'
      })
      ;(sequelize.transaction as jest.Mock).mockImplementation(
        async (callback: (transaction: unknown) => Promise<void>) => {
          events.push('transaction opened')
          await callback(transaction)
          events.push('transaction committed')
        },
      )
    })

    it('finishes every upload before the transaction opens', async () => {
      await sync()

      expect(events).toEqual([
        'upload started',
        'upload started',
        'upload finished',
        'upload finished',
        'transaction opened',
        'transaction committed',
      ])
    })

    it('writes the rows of the uploaded objects in the transaction', async () => {
      await sync()

      const uploadedKeys = awsS3Service.putObject.mock.calls.map(
        ([, key]) => key,
      )

      expect(uploadedKeys).toHaveLength(2)
      expect(
        policeDigitalCaseFileRepositoryService.create,
      ).toHaveBeenCalledTimes(2)
      uploadedKeys.forEach((key) => {
        expect(caseFileRepositoryService.create).toHaveBeenCalledWith(
          caseId,
          expect.objectContaining({
            id: key.split('/')[1],
            key,
            size: Buffer.from('mock-pdf').length,
          }),
          { transaction },
        )
      })
      expect(courtDocumentRepositoryService.create).toHaveBeenCalledTimes(2)
    })

    it('uploads nothing for a police file that already has a metadata case file', async () => {
      caseFileRepositoryService.findByCaseAndPoliceFileId.mockImplementation(
        async (_caseId, policeFileId) =>
          policeFileId === policeDigitalFileId
            ? ({ id: 'existing-metadata-file' } as CaseFile)
            : null,
      )

      await sync()

      expect(awsS3Service.putObject).toHaveBeenCalledTimes(1)
      expect(
        policeDigitalCaseFileRepositoryService.create,
      ).toHaveBeenCalledTimes(2)
      expect(caseFileRepositoryService.create).toHaveBeenCalledTimes(1)
      expect(caseFileRepositoryService.create).toHaveBeenCalledWith(
        caseId,
        expect.objectContaining({ policeFileId: otherPoliceDigitalFileId }),
        { transaction },
      )
    })

    it('writes no row when an upload fails', async () => {
      const error = new Error('Upload failed')
      awsS3Service.putObject.mockRejectedValueOnce(error)

      await expect(sync()).rejects.toThrow(error)

      expect(sequelize.transaction).not.toHaveBeenCalled()
      expect(
        policeDigitalCaseFileRepositoryService.create,
      ).not.toHaveBeenCalled()
      expect(caseFileRepositoryService.create).not.toHaveBeenCalled()
      expect(courtDocumentRepositoryService.create).not.toHaveBeenCalled()
    })

    it('surfaces an insert failure after the uploads have succeeded', async () => {
      const error = new Error('Insert failed')
      caseFileRepositoryService.create.mockRejectedValueOnce(error)

      await expect(sync()).rejects.toThrow(error)

      expect(awsS3Service.putObject).toHaveBeenCalledTimes(2)
      expect(events).not.toContain('transaction committed')
    })
  })
})
