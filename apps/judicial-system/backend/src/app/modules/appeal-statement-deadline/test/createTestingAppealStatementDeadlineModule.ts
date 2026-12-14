import { Sequelize } from 'sequelize-typescript'

import { Test } from '@nestjs/testing'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import {
  SharedAuthModule,
  sharedAuthModuleConfig,
} from '@judicial/judicial-system/auth'
import type { Message } from '@judicial/judicial-system/message'

import { queueMessagesAfterCommit } from '../../../middleware/queueMessagesAfterCommit'
import { CaseService } from '../../case'
import { CourtService } from '../../court'
import {
  AppealEventLogRepositoryService,
  AppealStatementDeadlineRepositoryService,
} from '../../repository'
import { AppealStatementController } from '../appealStatement.controller'
import { AppealStatementDeadlineController } from '../appealStatementDeadline.controller'
import { AppealStatementDeadlineService } from '../appealStatementDeadline.service'
import { InternalAppealStatementDeadlineController } from '../internalAppealStatementDeadline.controller'

jest.mock('../../../middleware/queueMessagesAfterCommit')
jest.mock('../../case/case.service')
jest.mock('../../court/court.service')
jest.mock('../../repository/services/appealEventLogRepository.service')
jest.mock('../../repository/services/appealStatementDeadlineRepository.service')

export const createTestingAppealStatementDeadlineModule = async () => {
  const appealStatementDeadlineModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        load: [sharedAuthModuleConfig],
      }),
    ],
    controllers: [
      AppealStatementDeadlineController,
      AppealStatementController,
      InternalAppealStatementDeadlineController,
    ],
    providers: [
      SharedAuthModule,
      CaseService,
      CourtService,
      AppealEventLogRepositoryService,
      AppealStatementDeadlineRepositoryService,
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
      AppealStatementDeadlineService,
    ],
  }).compile()

  const appealEventLogRepositoryService =
    appealStatementDeadlineModule.get<AppealEventLogRepositoryService>(
      AppealEventLogRepositoryService,
    )

  const appealStatementDeadlineRepositoryService =
    appealStatementDeadlineModule.get<AppealStatementDeadlineRepositoryService>(
      AppealStatementDeadlineRepositoryService,
    )

  const courtService =
    appealStatementDeadlineModule.get<CourtService>(CourtService)

  const logger = appealStatementDeadlineModule.get<Logger>(LOGGER_PROVIDER)

  const sequelize = appealStatementDeadlineModule.get<Sequelize>(Sequelize)

  const appealStatementDeadlineController =
    appealStatementDeadlineModule.get<AppealStatementDeadlineController>(
      AppealStatementDeadlineController,
    )

  const appealStatementController =
    appealStatementDeadlineModule.get<AppealStatementController>(
      AppealStatementController,
    )

  const internalAppealStatementDeadlineController =
    appealStatementDeadlineModule.get<InternalAppealStatementDeadlineController>(
      InternalAppealStatementDeadlineController,
    )

  // Every message the module queues goes through the helper, so this is the
  // whole of what a request would send.
  const queuedMessagesAfterCommit: Message[] = []
  const mockQueueMessagesAfterCommit = queueMessagesAfterCommit as jest.Mock
  mockQueueMessagesAfterCommit.mockImplementation((...msgs: Message[]) => {
    queuedMessagesAfterCommit.push(...msgs)
  })

  appealStatementDeadlineModule.close()

  return {
    queuedMessagesAfterCommit,
    appealEventLogRepositoryService,
    appealStatementDeadlineRepositoryService,
    courtService,
    logger,
    sequelize,
    appealStatementDeadlineController,
    appealStatementController,
    internalAppealStatementDeadlineController,
  }
}
