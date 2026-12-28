import { Response } from 'express'
import { Sequelize } from 'sequelize-typescript'

import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'

import {
  CurrentHttpUser,
  JwtAuthUserGuard,
  RolesGuard,
  RolesRules,
} from '@judicial/judicial-system/auth'
import { indictmentCases, type User } from '@judicial/judicial-system/types'

import { prisonSystemStaffRule, publicProsecutorStaffRule } from '../../guards'
import { getOrCreateTransaction } from '../../middleware'
import {
  CaseCompletedGuard,
  CaseExistsForUpdateGuard,
  CaseExistsGuard,
  CaseReadGuard,
  CaseTypeGuard,
  CaseWriteGuard,
  CurrentCase,
  PdfService,
} from '../case'
import { CurrentDefendant, DefendantExistsGuard } from '../defendant'
import { AppealVerdict, Case, Defendant } from '../repository'
import { UpdateAppealVerdictDto } from './dto/updateAppealVerdict.dto'
import { UpdateAppealVerdictAcquittalDto } from './dto/updateAppealVerdictAcquittal.dto'
import { UpdateAppealVerdictSupremeCourtAppealDto } from './dto/updateAppealVerdictSupremeCourtAppeal.dto'
import { CurrentAppealVerdict } from './guards/appealVerdict.decorator'
import { DefendantAppealVerdictExistsGuard } from './guards/defendantAppealVerdictExists.guard'
import { AppealVerdictService } from './appealVerdict.service'

@Controller('api/case/:caseId/appealVerdict')
@ApiTags('appeal verdicts')
@UseGuards(JwtAuthUserGuard, RolesGuard)
export class AppealVerdictController {
  constructor(
    private readonly appealVerdictService: AppealVerdictService,
    private readonly pdfService: PdfService,
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  @UseGuards(
    CaseExistsForUpdateGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Post('confirmServiceDecision')
  @ApiOkResponse({
    type: AppealVerdict,
    isArray: true,
    description:
      'Confirms the COA verdict service decision for every standing appellant and sends REQUIRED verdicts to electronic service',
  })
  async confirmServiceDecision(
    @Param('caseId') caseId: string,
    @CurrentCase() theCase: Case,
    @CurrentHttpUser() user: User,
  ): Promise<AppealVerdict[]> {
    this.logger.debug(
      `Confirming COA verdict service decision for case ${caseId}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealVerdictService.confirmServiceDecision(
      theCase,
      user,
      transaction,
    )
  }

  @UseGuards(
    CaseExistsForUpdateGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Post('clearServiceDecisionConfirmation')
  @ApiOkResponse({
    type: AppealVerdict,
    isArray: true,
    description:
      'Clears the COA verdict service decision confirmation so staff can correct it',
  })
  async clearServiceDecisionConfirmation(
    @Param('caseId') caseId: string,
    @CurrentCase() theCase: Case,
  ): Promise<AppealVerdict[]> {
    this.logger.debug(
      `Clearing COA verdict service decision confirmation for case ${caseId}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealVerdictService.clearServiceDecisionConfirmation(
      theCase,
      transaction,
    )
  }

  @UseGuards(
    CaseExistsForUpdateGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Patch('defendant/:defendantId')
  @ApiOkResponse({
    type: AppealVerdict,
    description:
      'Updates the COA verdict service decision for a defendant before it is sent',
  })
  async update(
    @Param('caseId') caseId: string,
    @Param('defendantId') defendantId: string,
    @CurrentCase() theCase: Case,
    @Body() dto: UpdateAppealVerdictDto,
  ): Promise<AppealVerdict> {
    this.logger.debug(
      `Updating COA verdict service decision of defendant ${defendantId} of case ${caseId}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealVerdictService.update(
      theCase,
      defendantId,
      dto,
      transaction,
    )
  }

  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Post('syncServiceStatuses')
  @ApiOkResponse({
    type: AppealVerdict,
    isArray: true,
    description:
      'Syncs COA verdict service statuses from the police for waiting defendants',
  })
  async syncServiceStatuses(
    @Param('caseId') caseId: string,
    @CurrentCase() theCase: Case,
    @CurrentHttpUser() user: User,
  ): Promise<AppealVerdict[]> {
    this.logger.debug(`Syncing COA verdict service statuses for case ${caseId}`)

    return this.appealVerdictService.syncServiceStatusesForCase(
      theCase,
      user,
      () => getOrCreateTransaction(this.sequelize),
    )
  }

  // Records whether the court of appeals verdict acquitted the defendant. Only
  // the public prosecution office keeps this record.
  @UseGuards(
    CaseExistsForUpdateGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
    DefendantExistsGuard,
    CaseCompletedGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Patch('defendant/:defendantId/acquittal')
  @ApiOkResponse({
    type: AppealVerdict,
    description:
      'Records whether the court of appeals verdict acquitted the defendant. The body is empty when no acquittal was recorded and there is none to remove',
  })
  async updateAcquittal(
    @Param('caseId') caseId: string,
    @Param('defendantId') defendantId: string,
    @CurrentCase() theCase: Case,
    @Body() dto: UpdateAppealVerdictAcquittalDto,
  ): Promise<AppealVerdict | null> {
    this.logger.debug(
      `Updating the COA verdict acquittal of defendant ${defendantId} of case ${caseId}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealVerdictService.updateAcquittal(
      theCase,
      defendantId,
      dto.isAcquittedByPublicProsecutionOffice,
      transaction,
    )
  }

  // Records whether the court of appeals verdict on the defendant has been
  // appealed to the supreme court. Only the public prosecution office keeps
  // this record.
  @UseGuards(
    CaseExistsForUpdateGuard,
    new CaseTypeGuard(indictmentCases),
    CaseWriteGuard,
    DefendantExistsGuard,
    CaseCompletedGuard,
  )
  @RolesRules(publicProsecutorStaffRule)
  @Patch('defendant/:defendantId/supremeCourtAppeal')
  @ApiOkResponse({
    type: AppealVerdict,
    description:
      'Records whether the court of appeals verdict on the defendant has been appealed to the supreme court. The body is empty when no appeal was recorded and there is none to remove',
  })
  async updateSupremeCourtAppeal(
    @Param('caseId') caseId: string,
    @Param('defendantId') defendantId: string,
    @CurrentCase() theCase: Case,
    @CurrentDefendant() defendant: Defendant,
    @Body() dto: UpdateAppealVerdictSupremeCourtAppealDto,
  ): Promise<AppealVerdict | null> {
    this.logger.debug(
      `Updating the supreme court appeal of the COA verdict of defendant ${defendantId} of case ${caseId}`,
    )

    const transaction = await getOrCreateTransaction(this.sequelize)

    return this.appealVerdictService.updateSupremeCourtAppeal(
      theCase,
      defendant,
      dto.isAppealedToSupremeCourt,
      transaction,
    )
  }

  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    CaseReadGuard,
    DefendantExistsGuard,
    DefendantAppealVerdictExistsGuard,
    CaseCompletedGuard,
  )
  @RolesRules(publicProsecutorStaffRule, prisonSystemStaffRule)
  @Get('defendant/:defendantId/serviceCertificate')
  @Header('Content-Type', 'application/pdf')
  @ApiOkResponse({
    content: { 'application/pdf': {} },
    description:
      'Gets the court of appeals verdict service certificate for a given defendant as a pdf document',
  })
  async getServiceCertificatePdf(
    @Param('caseId') caseId: string,
    @Param('defendantId') defendantId: string,
    @CurrentCase() theCase: Case,
    @CurrentDefendant() defendant: Defendant,
    @CurrentAppealVerdict() appealVerdict: AppealVerdict,
    @Res() res: Response,
  ): Promise<void> {
    this.logger.debug(
      `Getting court of appeals verdict service certificate for defendant ${defendantId} of case ${caseId} as a pdf document`,
    )

    const pdf = await this.pdfService.getAppealVerdictServiceCertificatePdf(
      theCase,
      defendant,
      appealVerdict,
      await this.appealVerdictService.getDeliveredToDefenderName(
        defendant,
        appealVerdict,
      ),
    )

    res.end(pdf)
  }
}
