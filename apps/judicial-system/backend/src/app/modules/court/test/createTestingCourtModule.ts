import { mock } from 'jest-mock-extended'

import { Test } from '@nestjs/testing'

import { EmailService } from '@judicial/email-service'
import { LOGGER_PROVIDER } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import { CourtClientService } from '@judicial/judicial-system/court-client'

import { EventService } from '../../event'
import {
  CaseRepositoryService,
  RobotLogRepositoryService,
} from '../../repository'
import { courtModuleConfig } from '../court.config'
import { CourtService } from '../court.service'

export const createTestingCourtModule = async () => {
  const courtModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        load: [courtModuleConfig],
      }),
    ],
    providers: [
      {
        provide: LOGGER_PROVIDER,
        useValue: {
          debug: jest.fn(),
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
        },
      },
      {
        provide: CaseRepositoryService,
        useValue: {
          findByIdWithJudgeAndRegistrar: jest.fn().mockResolvedValue(null),
        },
      },
      {
        provide: RobotLogRepositoryService,
        useValue: {
          existsForCaseTypeAndElements: jest.fn(),
          create: jest.fn().mockResolvedValue({ id: '', seqNumber: 0 }),
          markDelivered: jest.fn(),
        },
      },
      CourtService,
    ],
  })
    .useMocker((token) => {
      if (typeof token === 'function') {
        return mock()
      }
    })
    .compile()

  const courtClientService =
    courtModule.get<CourtClientService>(CourtClientService)

  const emailService = courtModule.get<EmailService>(EmailService)

  const eventService = courtModule.get<EventService>(EventService)

  const courtService = courtModule.get<CourtService>(CourtService)

  const caseRepositoryService = courtModule.get<CaseRepositoryService>(
    CaseRepositoryService,
  )

  const robotLogRepositoryService = courtModule.get<RobotLogRepositoryService>(
    RobotLogRepositoryService,
  )

  courtModule.close()

  return {
    courtClientService,
    emailService,
    eventService,
    courtService,
    caseRepositoryService,
    robotLogRepositoryService,
  }
}
