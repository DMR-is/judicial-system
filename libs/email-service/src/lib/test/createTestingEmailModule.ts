import { Test } from '@nestjs/testing'

import { logger, LOGGER_PROVIDER } from '@judicial/logging'
import { ConfigModule } from '@judicial/nest/config'

import { emailModuleConfig } from '../email.config'
import { EmailService } from '../email.service'

export const createTestingEmailModule = async () => {
  const emailModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        load: [emailModuleConfig],
      }),
    ],
    providers: [
      EmailService,
      {
        provide: LOGGER_PROVIDER,
        useValue: logger,
      },
    ],
  }).compile()

  return emailModule
}
