import { forwardRef, Module } from '@nestjs/common'

import { CaseModule, CourtModule, RepositoryModule } from '..'
import { AppealStatementController } from './appealStatement.controller'
import { AppealStatementDeadlineController } from './appealStatementDeadline.controller'
import { AppealStatementDeadlineService } from './appealStatementDeadline.service'
import { InternalAppealStatementDeadlineController } from './internalAppealStatementDeadline.controller'

@Module({
  imports: [
    forwardRef(() => CaseModule),
    forwardRef(() => RepositoryModule),
    forwardRef(() => CourtModule),
  ],
  controllers: [
    AppealStatementDeadlineController,
    AppealStatementController,
    InternalAppealStatementDeadlineController,
  ],
  providers: [AppealStatementDeadlineService],
  exports: [AppealStatementDeadlineService],
})
export class AppealStatementDeadlineModule {}
