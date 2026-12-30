import { MiddlewareConsumer, Module } from '@nestjs/common'
import { APP_INTERCEPTOR } from '@nestjs/core'
import { SequelizeModule } from '@nestjs/sequelize'

import { signingModuleConfig } from '@judicial/dokobit-signing'
import { emailModuleConfig } from '@judicial/email-service'
import { ConfigModule } from '@judicial/nest/config'
import { ProblemModule } from '@judicial/nest/problem'
import { smsModuleConfig } from '@judicial/nova-sms'

import {
  SharedAuthModule,
  sharedAuthModuleConfig,
} from '@judicial/judicial-system/auth'
import { courtClientModuleConfig } from '@judicial/judicial-system/court-client'
import { courtPublicationsClientModuleConfig } from '@judicial/judicial-system/court-publications-client'
import {
  MessageMiddleware,
  MessageModule,
  messageModuleConfig,
} from '@judicial/judicial-system/message'

import { TransactionCommitInterceptor } from './interceptors'
import {
  CaseContextMiddleware,
  RequestContextMiddleware,
  TransactionContextMiddleware,
} from './middleware'
import {
  AppealCaseModule,
  appealCaseModuleConfig,
  AppealCourtSessionModule,
  AppealStatementDeadlineModule,
  AppealSummonsModule,
  AppealVerdictModule,
  awsS3ModuleConfig,
  CaseModule,
  caseModuleConfig,
  CaseTableModule,
  CourtAgendaModule,
  courtModuleConfig,
  CourtSessionModule,
  CriminalRecordModule,
  criminalRecordModuleConfig,
  DefendantModule,
  EventLogModule,
  eventModuleConfig,
  FileModule,
  IndictmentCountModule,
  InstitutionModule,
  lawyerRegistryConfig,
  LawyerRegistryModule,
  MessageSuspensionModule,
  NotificationModule,
  notificationModuleConfig,
  PoliceModule,
  policeModuleConfig,
  RepositoryModule,
  ServiceInterruptionBannerModule,
  StatisticsModule,
  SubpoenaModule,
  UserModule,
  userModuleConfig,
  VerdictModule,
  VictimModule,
} from './modules'
import { SequelizeConfigService } from './sequelizeConfig.service'

@Module({
  imports: [
    SequelizeModule.forRootAsync({
      useClass: SequelizeConfigService,
    }),
    SharedAuthModule,
    AppealCaseModule,
    CaseModule,
    CourtSessionModule,
    CourtAgendaModule,
    DefendantModule,
    IndictmentCountModule,
    UserModule,
    InstitutionModule,
    FileModule,
    CriminalRecordModule,
    NotificationModule,
    PoliceModule,
    EventLogModule,
    SubpoenaModule,
    AppealCourtSessionModule,
    AppealStatementDeadlineModule,
    AppealSummonsModule,
    AppealVerdictModule,
    VerdictModule,
    VictimModule,
    CaseTableModule,
    LawyerRegistryModule,
    StatisticsModule,
    RepositoryModule,
    MessageSuspensionModule,
    ServiceInterruptionBannerModule,
    MessageModule,
    ProblemModule.forRoot({ logAllErrors: true }),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        sharedAuthModuleConfig,
        signingModuleConfig,
        smsModuleConfig,
        emailModuleConfig,
        courtClientModuleConfig,
        courtPublicationsClientModuleConfig,
        messageModuleConfig,
        appealCaseModuleConfig,
        caseModuleConfig,
        notificationModuleConfig,
        lawyerRegistryConfig,
        policeModuleConfig,
        userModuleConfig,
        awsS3ModuleConfig,
        eventModuleConfig,
        courtModuleConfig,
        criminalRecordModuleConfig,
      ],
    }),
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: TransactionCommitInterceptor },
  ],
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}')
    consumer
      .apply(CaseContextMiddleware)
      .forRoutes(
        '/api/case/:caseId',
        '/api/internal/case/:caseId',
        '/api/internal/case/indictment/:caseId',
      )
    consumer.apply(MessageMiddleware).forRoutes('{*splat}')
    consumer.apply(TransactionContextMiddleware).forRoutes('{*splat}')
  }
}
