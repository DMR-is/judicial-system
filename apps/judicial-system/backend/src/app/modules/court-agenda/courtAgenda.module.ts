import { forwardRef, Module } from '@nestjs/common'

import { CourtPublicationsClientModule } from '@judicial/judicial-system/court-publications-client'

import { RepositoryModule } from '..'
import { CourtAgendaService } from './courtAgenda.service'
import { InternalCourtAgendaController } from './internalCourtAgenda.controller'

@Module({
  imports: [CourtPublicationsClientModule, forwardRef(() => RepositoryModule)],
  controllers: [InternalCourtAgendaController],
  providers: [CourtAgendaService],
  exports: [CourtAgendaService],
})
export class CourtAgendaModule {}
