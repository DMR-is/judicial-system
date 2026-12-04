import { Module } from '@nestjs/common'

import { LoggingModule } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import {
  MessageModule,
  messageModuleConfig,
} from '@judicial/judicial-system/message'

import { appModuleConfig } from './app.config'
import { AppService } from './app.service'

@Module({
  imports: [
    LoggingModule,
    MessageModule,
    ConfigModule.forRoot({
      isGlobal: true,
      load: [messageModuleConfig, appModuleConfig],
    }),
  ],
  providers: [AppService],
})
export class AppModule {}
