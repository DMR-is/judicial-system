import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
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

const parseDate = (name: string, value?: string): Date | undefined => {
  if (value === undefined || value === '') {
    return undefined
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Invalid ${name}: ${value}`)
  }

  return date
}

const startOfToday = (): Date => {
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)

  return today
}

@UseGuards(TokenGuard)
@Controller('api/internal')
@ApiTags('internal court agenda')
export class InternalCourtAgendaController {
  constructor(
    private readonly courtAgendaService: CourtAgendaService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  // Reads the Court of Appeals' published agenda straight from the court
  // service, from the start of today unless dateFrom says otherwise
  @Get('court-agenda/court-of-appeals')
  @ApiOkResponse({
    description: "Gets the Court of Appeals' published court sessions",
  })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  async getCourtOfAppealsAgenda(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ): Promise<CourtAgendaBooking[]> {
    this.logger.debug("Getting the Court of Appeals' published agenda")

    return this.courtAgendaService.getCourtOfAppealsAgenda(
      parseDate('dateFrom', dateFrom) ?? startOfToday(),
      parseDate('dateTo', dateTo),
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
    @Body('dateFrom') dateFrom?: string,
    @Body('confirmCancellations') confirmCancellations?: boolean,
  ): Promise<CourtAgendaSyncResult> {
    this.logger.debug("Syncing the Court of Appeals' published agenda")

    return this.courtAgendaService.syncCourtOfAppealsAgenda(
      parseDate('dateFrom', dateFrom) ?? startOfToday(),
      // Cancellations the sync held back as implausible go through only
      // when a person has looked and says so
      confirmCancellations === true,
    )
  }
}
