import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { v4 as uuid } from 'uuid'

import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import {
  CaseFileCategory,
  CaseFileState,
  CaseState,
  CaseType,
  CourtDocumentType,
  hasIndictmentCaseBeenSubmittedToCourt,
  type User,
} from '@judicial/judicial-system/types'

import { createDigitalCaseFileMetadataPdf } from '../../../formatters'
import { AwsS3Service } from '../../aws-s3'
import { PoliceSystemDigitalCaseFile } from '../../police/models/PoliceSystemDigitalCaseFile.model'
import { PoliceService } from '../../police/police.service'
import {
  CaseFileRepositoryService,
  CourtDocumentRepositoryService,
  PoliceDigitalCaseFileRepositoryService,
} from '../../repository'
import { UpdatePoliceDigitalCaseFileDto } from '../dto/updatePoliceDigitalCaseFiles.dto'
import { PoliceDigitalCaseFileSyncResult } from '../models/policeDigitalCaseFileSyncResult.model'
import { getFilesToCreate } from './getFilesToCreate'
import { truncateToVarchar, VARCHAR_DEFAULT_LIMIT } from './truncateToVarchar'

// A metadata pdf that is in S3 and has no case file row yet.
interface UploadedMetadataFile {
  id: string
  key: string
  size: number
}

@Injectable()
export class PoliceDigitalCaseFileService {
  constructor(
    private readonly policeDigitalCaseFileRepositoryService: PoliceDigitalCaseFileRepositoryService,
    private readonly courtDocumentRepositoryService: CourtDocumentRepositoryService,
    private readonly caseFileRepositoryService: CaseFileRepositoryService,
    private readonly policeService: PoliceService,
    private readonly awsS3Service: AwsS3Service,
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  // Builds the metadata pdf of a police digital case file and uploads it to
  // S3. Runs before the sync's transaction: the upload is an outside call, and
  // every insert in that transaction holds a key share lock on the case row,
  // which the locking case reads of other requests wait on. Uploading first
  // also keeps a case file row from ever existing without its object - a
  // failed upload fails the sync before anything is written. What can be left
  // behind is an object without a row, when the inserts fail afterwards.
  private async uploadMetadataFile(
    caseId: string,
    caseType: CaseType,
    file: PoliceSystemDigitalCaseFile,
    displayName: string,
  ): Promise<UploadedMetadataFile | undefined> {
    // Decides whether the police file gets a metadata case file at all, so it
    // is read ahead of the upload - outside the transaction, which does not
    // exist yet.
    const existingFile =
      await this.caseFileRepositoryService.findByCaseAndPoliceFileId(
        caseId,
        file.id,
      )

    if (existingFile) {
      return undefined
    }

    try {
      this.logger.debug(
        `Uploading metadata case file for digital case file ${file.id} in case ${caseId}`,
        {
          caseId,
          policeDigitalFileId: file.id,
          policeCaseNumber: file.policeCaseNumber,
          policeExternalVendorId: file.policeExternalVendorId,
          displayDate: file.displayDate,
          metadataFileName: displayName,
        },
      )

      const pdfBuffer = await createDigitalCaseFileMetadataPdf({
        name: displayName,
        policeDigitalFileId: file.id,
        policeExternalVendorId: file.policeExternalVendorId,
        displayDate: file.displayDate,
      })

      const id = uuid()
      // Keep the S3/DB key short and independent of the police display name so
      // an overlong title cannot overflow case_file.key (varchar 255).
      const key = `${caseId}/${id}/metadata.pdf`

      await this.awsS3Service.putObject(caseType, key, pdfBuffer)

      return { id, key, size: pdfBuffer.length }
    } catch (error) {
      this.logger.error(
        `Failed to upload metadata case file for digital case file ${file.id} in case ${caseId}`,
        { error },
      )

      throw error
    }
  }

  private async createMetadataCaseFile(
    caseId: string,
    caseState: CaseState,
    withCourtSessions: boolean,
    submittedBy: string | undefined,
    file: PoliceSystemDigitalCaseFile,
    displayName: string,
    uploadedFile: UploadedMetadataFile,
    transaction: Transaction,
  ): Promise<void> {
    try {
      const caseFileName = `${truncateToVarchar(
        displayName,
        VARCHAR_DEFAULT_LIMIT - '.pdf'.length,
      )}.pdf`

      const metadataCaseFile = await this.caseFileRepositoryService.create(
        caseId,
        {
          id: uploadedFile.id,
          name: caseFileName,
          type: 'application/pdf',
          category: CaseFileCategory.PROSECUTOR_CASE_FILE,
          state: CaseFileState.STORED_IN_RVG,
          key: uploadedFile.key,
          size: uploadedFile.size,
          policeCaseNumber: file.policeCaseNumber,
          policeFileId: file.id,
          displayDate: file.displayDate,
          userGeneratedFilename: displayName,
          submittedBy,
        },
        { transaction },
      )

      if (
        [CaseState.SUBMITTED, CaseState.RECEIVED].includes(caseState) &&
        withCourtSessions
      ) {
        await this.courtDocumentRepositoryService.create(
          caseId,
          {
            documentType: CourtDocumentType.UPLOADED_DOCUMENT,
            name: truncateToVarchar(
              metadataCaseFile.userGeneratedFilename ?? metadataCaseFile.name,
            ),
            caseFileId: metadataCaseFile.id,
          },
          { transaction },
        )
      }

      this.logger.debug(
        `Successfully created metadata case file for digital case file ${file.id} in case ${caseId}`,
        {
          caseId,
          policeDigitalFileId: file.id,
          metadataCaseFileId: uploadedFile.id,
          s3Key: uploadedFile.key,
        },
      )
    } catch (error) {
      this.logger.error(
        `Failed to create metadata case file for digital case file ${file.id} in case ${caseId}`,
        { error },
      )

      throw error
    }
  }

  async syncAndGetPoliceDigitalCaseFiles(
    caseId: string,
    caseType: CaseType,
    caseState: CaseState,
    courtCaseNumber: string | null | undefined,
    withCourtSessions: boolean,
    submittedBy: string | undefined,
    policeCaseNumbers: string[],
    user: User,
  ): Promise<PoliceDigitalCaseFileSyncResult[]> {
    this.logger.debug(`Syncing police digital case files for case ${caseId}`)

    const [policeSystemDigitalCaseFiles, currentPoliceDigitalCaseFiles] =
      await Promise.all([
        this.policeService.getAllPoliceSystemDigitalCaseFiles(caseId, user, {
          courtCaseNumber,
          policeCaseNumbers,
        }),
        this.policeDigitalCaseFileRepositoryService.findByCaseId(caseId),
      ])

    // Only consider files from the police system whose policeCaseNumber is
    // among the stored ones on the case
    const relevantDigitalCaseFiles = policeSystemDigitalCaseFiles.filter((f) =>
      policeCaseNumbers.includes(f.policeCaseNumber),
    )

    const policeSystemDigitalCaseFileIds = new Set(
      relevantDigitalCaseFiles.map((f) => f.id),
    )

    // Auto-create DB entries for relevant police digital case files not yet
    // stored from the police system
    const filesToCreate = getFilesToCreate(
      policeSystemDigitalCaseFiles,
      currentPoliceDigitalCaseFiles,
      policeCaseNumbers,
    )
    const newlyCreatedPoliceDigitalFileIds = new Set(
      filesToCreate.map((f) => f.id),
    )

    // Only create metadata case files for cases that have a court case number
    // and have been submitted to court
    const shouldCreateMetadataCaseFiles =
      caseType === CaseType.INDICTMENT &&
      Boolean(courtCaseNumber) &&
      hasIndictmentCaseBeenSubmittedToCourt(caseState)

    if (filesToCreate.length > 0) {
      // Every upload has finished before the transaction opens, so the
      // transaction holds its locks for the inserts alone. Each new file
      // carries its own upload, so a row cannot end up pointing at another
      // file's pdf.
      const newFiles = await Promise.all(
        filesToCreate.map(async (file) => {
          const displayName = truncateToVarchar(file.name)

          return {
            file,
            displayName,
            uploadedMetadataFile: shouldCreateMetadataCaseFiles
              ? await this.uploadMetadataFile(
                  caseId,
                  caseType,
                  file,
                  displayName,
                )
              : undefined,
          }
        }),
      )

      await this.sequelize.transaction(async (transaction) => {
        await Promise.all(
          newFiles.map(async ({ file, displayName, uploadedMetadataFile }) => {
            await this.policeDigitalCaseFileRepositoryService.create(
              {
                caseId,
                policeCaseNumber: file.policeCaseNumber,
                policeDigitalFileId: file.id,
                policeExternalVendorId: file.policeExternalVendorId,
                name: displayName,
                displayDate: file.displayDate,
              },
              { transaction },
            )

            if (uploadedMetadataFile) {
              await this.createMetadataCaseFile(
                caseId,
                caseState,
                withCourtSessions,
                submittedBy,
                file,
                displayName,
                uploadedMetadataFile,
                transaction,
              )
            }
          }),
        )
      })
    }

    // Re-fetch only if we inserted new records
    const currentDigitalCaseFiles =
      filesToCreate.length > 0
        ? await this.policeDigitalCaseFileRepositoryService.findByCaseId(caseId)
        : currentPoliceDigitalCaseFiles

    return currentDigitalCaseFiles
      .filter((f) => policeCaseNumbers.includes(f.policeCaseNumber)) // sanity step, if police case number is removed, we should clean up relevant digital case files
      .map((f) => ({
        id: f.id,
        caseId: f.caseId,
        policeCaseNumber: f.policeCaseNumber,
        policeDigitalFileId: f.policeDigitalFileId,
        policeExternalVendorId: f.policeExternalVendorId,
        name: f.name,
        displayDate: f.displayDate,
        orderWithinChapter: f.orderWithinChapter,
        isDeletable: !policeSystemDigitalCaseFileIds.has(f.policeDigitalFileId),
        isNew: newlyCreatedPoliceDigitalFileIds.has(f.policeDigitalFileId),
      }))
  }

  async getTokenUrl(
    caseId: string,
    user: User,
    policeDigitalFileId: string,
    caseNumbers?: {
      courtCaseNumber?: string | null
      policeCaseNumbers?: string[]
    },
  ): Promise<string> {
    // A token URL is only issued for a file that is synced to the case
    const policeDigitalCaseFiles =
      await this.policeDigitalCaseFileRepositoryService.findByCaseId(caseId)
    const isFileOfCase = policeDigitalCaseFiles.some(
      (file) =>
        file.policeDigitalFileId === policeDigitalFileId &&
        (!caseNumbers?.policeCaseNumbers ||
          caseNumbers.policeCaseNumbers.includes(file.policeCaseNumber)),
    )

    if (!isFileOfCase) {
      throw new NotFoundException(
        `Police digital case file ${policeDigitalFileId} of case ${caseId} not found`,
      )
    }

    return this.policeService.getTokenUrl(
      caseId,
      user.nationalId,
      policeDigitalFileId,
      user,
      'getPoliceDigitalCaseFileTokenUrl',
      caseNumbers,
    )
  }

  async updatePoliceDigitalCaseFileOrders(
    caseId: string,
    updates: UpdatePoliceDigitalCaseFileDto[],
    transaction: Transaction,
  ): Promise<void> {
    this.logger.debug(
      `Updating police digital case file orders for case ${caseId}`,
    )

    await Promise.all(
      updates.map((update) =>
        this.policeDigitalCaseFileRepositoryService.update(
          caseId,
          update.id,
          { orderWithinChapter: update.orderWithinChapter },
          { transaction },
        ),
      ),
    )
  }

  async deletePoliceDigitalCaseFile(
    caseId: string,
    id: string,
    transaction: Transaction,
  ): Promise<boolean> {
    this.logger.debug(`Deleting police digital case file ${id}`)

    return this.policeDigitalCaseFileRepositoryService.delete(caseId, id, {
      transaction,
    })
  }

  async deleteAllForPoliceCaseNumber(
    caseId: string,
    policeCaseNumber: string,
    transaction: Transaction,
  ): Promise<void> {
    this.logger.debug(
      `Deleting all police digital case files for case ${caseId} and police case number ${policeCaseNumber}`,
    )

    return this.policeDigitalCaseFileRepositoryService.deleteAllForPoliceCaseNumber(
      caseId,
      policeCaseNumber,
      { transaction },
    )
  }
}
