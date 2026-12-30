import { Injectable } from '@nestjs/common'

import {
  COURT_OF_APPEALS_PUBLICATIONS_ID,
  CourtAgendaBooking,
  CourtPublicationsClientService,
} from '@judicial/judicial-system/court-publications-client'

@Injectable()
export class CourtAgendaService {
  constructor(
    private readonly courtPublicationsClientService: CourtPublicationsClientService,
  ) {}

  getCourtOfAppealsAgenda(
    dateFrom: Date,
    dateTo?: Date,
  ): Promise<CourtAgendaBooking[]> {
    return this.courtPublicationsClientService.getPublishedBookings({
      courts: [COURT_OF_APPEALS_PUBLICATIONS_ID],
      dateFrom,
      dateTo,
    })
  }
}
