import { Module } from '@nestjs/common'

import { LoggingModule } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import {
  MessageModule,
  messageModuleConfig,
} from '@judicial/judicial-system/message'

import { appModuleConfig } from './app.config'
import { HealthController } from './health.controller'
import { InternalDeliveryService } from './internalDelivery.service'
import { MessageHandlerService } from './messageHandler.service'
import { SuspensionSettingsService } from './suspensionSettings.service'

@Module({
  imports: [
    LoggingModule,
    MessageModule,
    ConfigModule.forRoot({
      isGlobal: true,
      load: [messageModuleConfig, appModuleConfig],
    }),
  ],
  controllers: [HealthController],
  providers: [
    InternalDeliveryService,
    SuspensionSettingsService,
    MessageHandlerService,
  ],
})
export class AppModule {}
