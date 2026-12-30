import endOfDay from 'date-fns/endOfDay'
import startOfToday from 'date-fns/startOfToday'

import {
  Body,
  Controller,
  Get,
  Inject,
  ParseDatePipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import { TokenGuard } from '@judicial/judicial-system/auth'
import type { CourtAgendaBooking } from '@judicial/judicial-system/court-publications-client'

import {
  CourtAgendaService,
  type CourtAgendaSyncResult,
} from './courtAgenda.service'

@UseGuards(TokenGuard)
@Controller('api/internal')
@ApiTags('internal court agenda')
export class InternalCourtAgendaController {
  constructor(
    private readonly courtAgendaService: CourtAgendaService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  // Reads the Court of Appeals' published agenda straight from the court
  // service, from the start of today unless dateFrom says otherwise. dateTo
  // names the last day to include: the service takes it as a point in time,
  // so a bare date would stop at that day's first minute.
  @Get('court-agenda/court-of-appeals')
  @ApiOkResponse({
    description: "Gets the Court of Appeals' published court sessions",
  })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  async getCourtOfAppealsAgenda(
    @Query(
      'dateFrom',
      new ParseDatePipe({ optional: true, default: startOfToday }),
    )
    dateFrom: Date,
    @Query('dateTo', new ParseDatePipe({ optional: true })) dateTo?: Date,
  ): Promise<CourtAgendaBooking[]> {
    this.logger.debug("Getting the Court of Appeals' published agenda")

    return this.courtAgendaService.getCourtOfAppealsAgenda(
      dateFrom,
      dateTo ? endOfDay(dateTo) : undefined,
    )
  }

  // Brings the sessions of the verdict appeals in line with the Court of
  // Appeals' published agenda, from the start of today unless dateFrom says
  // otherwise. The service stores the changes in the request's transaction
  // and leaves the commit to the request, so the mails about them are only
  // queued once they are stored; the handler must return right after it.
  @Post('court-agenda/court-of-appeals/sync')
  @ApiCreatedResponse({
    description:
      "Syncs the verdict appeals' court sessions with the Court of Appeals' published agenda",
  })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        dateFrom: { type: 'string' },
        confirmCancellations: { type: 'boolean' },
      },
    },
  })
  async syncCourtOfAppealsAgenda(
    @Body(
      'dateFrom',
      new ParseDatePipe({ optional: true, default: startOfToday }),
    )
    dateFrom: Date,
    @Body('confirmCancellations') confirmCancellations?: boolean,
  ): Promise<CourtAgendaSyncResult> {
    this.logger.debug("Syncing the Court of Appeals' published agenda")

    return this.courtAgendaService.syncCourtOfAppealsAgenda(
      dateFrom,
      // A run the sync held back because its cancellations were implausible
      // goes through only when a person has looked and says so
      confirmCancellations === true,
    )
  }
}
