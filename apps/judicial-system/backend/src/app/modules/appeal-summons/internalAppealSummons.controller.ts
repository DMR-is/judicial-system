import { Sequelize } from 'sequelize-typescript'

import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import {
  AuditedAction,
  AuditTrailService,
} from '@judicial/judicial-system/audit-trail'
import { TokenGuard } from '@judicial/judicial-system/auth'
import { messageEndpoint, MessageType } from '@judicial/judicial-system/message'
import { indictmentCases } from '@judicial/judicial-system/types'

import { getOrCreateTransaction } from '../../middleware'
import { CurrentAppealCase } from '../appeal-case/guards/appealCase.decorator'
import { AppealCaseExistsGuard } from '../appeal-case/guards/appealCaseExists.guard'
import {
  CaseExistsForUpdateGuard,
  CaseExistsGuard,
  CaseTypeGuard,
  CurrentCase,
} from '../case'
import { EventService } from '../event'
import {
  AppealCase,
  AppealSummons,
  AppealSummonsRepositoryService,
  AppealSummonsServiceRecipient,
  Case,
} from '../repository'
import { DeliverDto } from './dto/deliver.dto'
import { DeliverServiceCertificateDto } from './dto/deliverServiceCertificate.dto'
import { PoliceUpdateAppealSummonsServiceDto } from './dto/policeUpdateAppealSummonsService.dto'
import {
  CurrentAppealSummons,
  CurrentAppealSummonsService,
} from './guards/appealSummons.decorator'
import { AppealSummonsExistsGuard } from './guards/appealSummonsExists.guard'
import { AppealSummonsServiceExistsGuard } from './guards/appealSummonsServiceExists.guard'
import { AppealSummonsServiceOnCaseGuard } from './guards/appealSummonsServiceOnCase.guard'
import { ExternalPoliceAppealSummonsServiceExistsGuard } from './guards/externalPoliceAppealSummonsServiceExists.guard'
import { DeliverResponse } from './models/deliver.response'
import { AppealSummonsService } from './appealSummons.service'

@Controller('api/internal')
@ApiTags('internal appeal summons')
@UseGuards(TokenGuard)
export class InternalAppealSummonsController {
  constructor(
    private readonly appealSummonsService: AppealSummonsService,
    private readonly appealSummonsRepositoryService: AppealSummonsRepositoryService,
    private readonly auditTrailService: AuditTrailService,
    private readonly eventService: EventService,
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    AppealSummonsExistsGuard,
  )
  @Post(
    `case/:caseId/${
      messageEndpoint[
        MessageType.DELIVERY_TO_NATIONAL_COMMISSIONERS_OFFICE_APPEAL_SUMMONS
      ]
    }/:appealSummonsId/:serviceId`,
  )
  @ApiOkResponse({
    type: DeliverResponse,
    description:
      'Delivers an appeal summons to the police centralized file service for one recipient',
  })
  async deliverAppealSummonsToNationalCommissionersOffice(
    @Param('caseId') caseId: string,
    @Param('appealSummonsId') appealSummonsId: string,
    @Param('serviceId') serviceId: string,
    @CurrentCase() theCase: Case,
    @CurrentAppealSummons() summons: AppealSummons,
    @Body() deliverDto: DeliverDto,
  ): Promise<DeliverResponse> {
    this.logger.debug(
      `Delivering appeal summons ${appealSummonsId} to the police centralized file service for service ${serviceId} of case ${caseId}`,
    )

    const service =
      summons.services?.find((row) => row.id === serviceId) ??
      (await this.appealSummonsRepositoryService.findServiceRecipientById(
        serviceId,
        appealSummonsId,
      ))

    if (!service) {
      throw new NotFoundException(
        `Appeal summons service ${serviceId} not found for summons ${appealSummonsId}`,
      )
    }

    const transaction = await this.sequelize.transaction()
    // Sequelize marks a transaction finished even when its commit fails, and
    // a rollback after that throws an error of its own that would hide the
    // real one.
    let commitAttempted = false

    try {
      const response = await this.auditTrailService.audit(
        deliverDto.user.id,
        AuditedAction.DELIVER_TO_NATIONAL_COMMISSIONERS_OFFICE_APPEAL_SUMMONS,
        this.appealSummonsService.deliverAppealSummonsToNationalCommissionersOffice(
          {
            theCase,
            summons,
            service: service as AppealSummonsServiceRecipient,
            user: deliverDto.user,
            transaction,
          },
        ),
        caseId,
      )

      commitAttempted = true
      await transaction.commit()

      return response
    } catch (error) {
      if (!commitAttempted) {
        await transaction.rollback()
      }

      if (error instanceof BadRequestException) {
        throw error
      }

      this.logger.error(
        `Failed to deliver appeal summons ${appealSummonsId} to national commissioners office for service ${serviceId} of case ${caseId}`,
        { error },
      )

      // Reported to the Slack error channel on every failed attempt, as the
      // delivery of a subpoena is. A missing national id is a data problem
      // and was answered above; this catches the PDF, the police call, the
      // database update and the commit.
      void this.eventService.postErrorEvent(
        'Villa við að senda áfrýjunarstefnu til RLS',
        { caseId, appealSummonsId, serviceId },
        error instanceof Error ? error : new Error(String(error)),
      )

      throw error
    }
  }

  // AppealCaseExistsGuard resolves the verdict appeal from the case the read
  // put on the request, and AppealSummonsExistsGuard the summons from that
  // appeal's own summonses.
  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    AppealCaseExistsGuard,
    AppealSummonsExistsGuard,
  )
  @Post(
    `case/:caseId/${
      messageEndpoint[MessageType.DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS]
    }/:appealCaseId/:appealSummonsId`,
  )
  @ApiOkResponse({
    type: DeliverResponse,
    description: 'Delivers an appeal summons to the court of appeals',
  })
  deliverAppealSummonsToCourtOfAppeals(
    @Param('caseId') caseId: string,
    @Param('appealCaseId') appealCaseId: string,
    @Param('appealSummonsId') appealSummonsId: string,
    @CurrentCase() theCase: Case,
    @CurrentAppealCase() appealCase: AppealCase,
    @CurrentAppealSummons() summons: AppealSummons,
    @Body() deliverDto: DeliverDto,
  ): Promise<DeliverResponse> {
    this.logger.debug(
      `Delivering appeal summons ${appealSummonsId} of appeal case ${appealCaseId} of case ${caseId} to the court of appeals`,
    )

    return this.appealSummonsService.deliverAppealSummonsToCourtOfAppeals(
      theCase,
      appealCase,
      summons,
      deliverDto.user,
    )
  }

  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    AppealCaseExistsGuard,
    AppealSummonsExistsGuard,
    AppealSummonsServiceExistsGuard,
  )
  @Post(
    `case/:caseId/${
      messageEndpoint[
        MessageType
          .DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS_SERVICE_CERTIFICATE
      ]
    }/:appealCaseId/:appealSummonsId/:serviceId`,
  )
  @ApiOkResponse({
    type: DeliverResponse,
    description:
      'Delivers the service certificate of an appeal summons for one recipient to the court of appeals',
  })
  deliverAppealSummonsServiceCertificateToCourtOfAppeals(
    @Param('caseId') caseId: string,
    @Param('appealCaseId') appealCaseId: string,
    @Param('appealSummonsId') appealSummonsId: string,
    @Param('serviceId') serviceId: string,
    @CurrentCase() theCase: Case,
    @CurrentAppealCase() appealCase: AppealCase,
    @CurrentAppealSummons() summons: AppealSummons,
    @CurrentAppealSummonsService() service: AppealSummonsServiceRecipient,
    @Body() deliverDto: DeliverServiceCertificateDto,
  ): Promise<DeliverResponse> {
    this.logger.debug(
      `Delivering the service certificate of service ${serviceId} of appeal summons ${appealSummonsId} of appeal case ${appealCaseId} of case ${caseId} to the court of appeals`,
    )

    return this.appealSummonsService.deliverAppealSummonsServiceCertificateToCourtOfAppeals(
      theCase,
      appealCase,
      summons,
      service,
      deliverDto.user,
    )
  }

  // Police name the service row, not the case: the external-police guard
  // supplies caseId, then the case is locked and the service is re-taken from
  // that locked include before the status write.
  @UseGuards(
    ExternalPoliceAppealSummonsServiceExistsGuard,
    CaseExistsForUpdateGuard,
    AppealSummonsServiceOnCaseGuard,
  )
  @Patch('appeal-summons-service/:policeDocumentId')
  @ApiOkResponse({
    type: AppealSummonsServiceRecipient,
    description:
      'Updates appeal summons service delivery status from the police',
  })
  async updateAppealSummonsService(
    @Param('policeDocumentId') policeDocumentId: string,
    @CurrentAppealSummonsService() service: AppealSummonsServiceRecipient,
    @CurrentCase() theCase: Case,
    @Body() update: PoliceUpdateAppealSummonsServiceDto,
  ): Promise<AppealSummonsServiceRecipient> {
    this.logger.info(
      `Updating appeal summons service by external police document id ${policeDocumentId} of ${theCase.id}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealSummonsService.updatePoliceDelivery(
      theCase,
      service,
      update,
      transaction,
    )
  }
}
