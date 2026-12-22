import { Sequelize } from 'sequelize-typescript'

import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import {
  auditTrailModuleConfig,
  AuditTrailService,
} from '@judicial/judicial-system/audit-trail'
import {
  SharedAuthModule,
  sharedAuthModuleConfig,
} from '@judicial/judicial-system/auth'
import { MessageService } from '@judicial/judicial-system/message'

import { CaseService, PdfService } from '../../case'
import { EventService } from '../../event'
import { FileService } from '../../file'
import { LawyerRegistryService } from '../../lawyer-registry/lawyerRegistry.service'
import { PoliceService } from '../../police'
import {
  AppealVerdictRepositoryService,
  Case,
  CaseRepositoryService,
  InstitutionRepositoryService,
} from '../../repository'
import { AppealVerdictController } from '../appealVerdict.controller'
import { AppealVerdictService } from '../appealVerdict.service'
import { InternalAppealVerdictController } from '../internalAppealVerdict.controller'

jest.mock('@judicial/judicial-system/message')
jest.mock('../../../middleware/queueMessagesAfterCommit')
jest.mock('../../case/case.service')
jest.mock('../../case/pdf.service')
jest.mock('../../event/event.service')
jest.mock('../../lawyer-registry/lawyerRegistry.service')
jest.mock('../../police/police.service')
jest.mock('../../file', () => ({
  FileService: class FileService {
    getCaseFileFromS3 = jest.fn()
  },
}))
jest.mock('../../file/file.service', () => ({
  FileService: class FileService {
    getCaseFileFromS3 = jest.fn()
  },
}))
jest.mock('../../repository/services/appealVerdictRepository.service')
jest.mock('../../repository/services/caseRepository.service')
jest.mock('../../repository/services/institutionRepository.service')

export const createTestingAppealVerdictModule = async () => {
  const appealVerdictModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        load: [sharedAuthModuleConfig, auditTrailModuleConfig],
      }),
    ],
    controllers: [AppealVerdictController, InternalAppealVerdictController],
    providers: [
      SharedAuthModule,
      MessageService,
      CaseService,
      PdfService,
      LawyerRegistryService,
      PoliceService,
      EventService,
      FileService,
      {
        provide: LOGGER_PROVIDER,
        useValue: {
          debug: jest.fn(),
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
        },
      },
      { provide: Sequelize, useValue: { transaction: jest.fn() } },
      AppealVerdictRepositoryService,
      CaseRepositoryService,
      InstitutionRepositoryService,
      AppealVerdictService,
      AuditTrailService,
    ],
  }).compile()

  const appealVerdictRepositoryService =
    appealVerdictModule.get<AppealVerdictRepositoryService>(
      AppealVerdictRepositoryService,
    )

  const caseRepositoryService = appealVerdictModule.get<CaseRepositoryService>(
    CaseRepositoryService,
  )

  const mockFindOriginalAncestorId =
    caseRepositoryService.findOriginalAncestorId as jest.Mock
  mockFindOriginalAncestorId.mockImplementation((theCase: Case) =>
    Promise.resolve(theCase.splitCaseId ?? theCase.id),
  )

  const institutionRepositoryService =
    appealVerdictModule.get<InstitutionRepositoryService>(
      InstitutionRepositoryService,
    )
  ;(institutionRepositoryService.findAllActive as jest.Mock).mockResolvedValue(
    [],
  )

  const appealVerdictService =
    appealVerdictModule.get<AppealVerdictService>(AppealVerdictService)

  const policeService = appealVerdictModule.get<PoliceService>(PoliceService)

  const fileService = appealVerdictModule.get<FileService>(FileService)

  const eventService = appealVerdictModule.get<EventService>(EventService)

  const appealVerdictController =
    appealVerdictModule.get<AppealVerdictController>(AppealVerdictController)

  const internalAppealVerdictController =
    appealVerdictModule.get<InternalAppealVerdictController>(
      InternalAppealVerdictController,
    )

  const sequelize = appealVerdictModule.get<Sequelize>(Sequelize)

  const pdfService = appealVerdictModule.get<PdfService>(PdfService)

  const lawyerRegistryService = appealVerdictModule.get<LawyerRegistryService>(
    LawyerRegistryService,
  )

  appealVerdictModule.close()

  return {
    appealVerdictController,
    internalAppealVerdictController,
    appealVerdictService,
    policeService,
    fileService,
    eventService,
    appealVerdictRepositoryService,
    caseRepositoryService,
    institutionRepositoryService,
    sequelize,
    pdfService,
    lawyerRegistryService,
  }
}
