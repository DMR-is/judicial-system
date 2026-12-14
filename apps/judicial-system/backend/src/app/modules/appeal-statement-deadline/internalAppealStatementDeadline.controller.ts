import {
  Body,
  Controller,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import { TokenGuard } from '@judicial/judicial-system/auth'
import { messageEndpoint, MessageType } from '@judicial/judicial-system/message'
import { indictmentCases } from '@judicial/judicial-system/types'

import { CurrentAppealCase } from '../appeal-case/guards/appealCase.decorator'
import { AppealCaseExistsGuard } from '../appeal-case/guards/appealCaseExists.guard'
import { CaseExistsGuard, CaseTypeGuard, CurrentCase } from '../case'
import { DeliverResponse } from '../case/models/deliver.response'
import { AppealCase, Case } from '../repository'
import { DeliverStatementDeadlineDto } from './dto/deliverStatementDeadline.dto'
import { AppealStatementDeadlineService } from './appealStatementDeadline.service'

@Controller('api/internal')
@ApiTags('internal appeal statement deadlines')
@UseGuards(TokenGuard)
export class InternalAppealStatementDeadlineController {
  constructor(
    private readonly appealStatementDeadlineService: AppealStatementDeadlineService,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  // AppealCaseExistsGuard resolves the appeal from the case the read put on
  // the request, and the deadline is looked up among that appeal's own.
  @UseGuards(
    CaseExistsGuard,
    new CaseTypeGuard(indictmentCases),
    AppealCaseExistsGuard,
  )
  @Post(
    `case/:caseId/${
      messageEndpoint[
        MessageType.DELIVERY_TO_COURT_OF_APPEALS_STATEMENT_DEADLINE
      ]
    }/:appealCaseId/:statementDeadlineId`,
  )
  @ApiOkResponse({
    type: DeliverResponse,
    description:
      'Delivers a statement deadline of a verdict appeal to the court of appeals',
  })
  deliverStatementDeadlineToCourtOfAppeals(
    @Param('caseId') caseId: string,
    @Param('appealCaseId') appealCaseId: string,
    @Param('statementDeadlineId') statementDeadlineId: string,
    @CurrentCase() theCase: Case,
    @CurrentAppealCase() appealCase: AppealCase,
    @Body() deliverDto: DeliverStatementDeadlineDto,
  ): Promise<DeliverResponse> {
    this.logger.debug(
      `Delivering statement deadline ${statementDeadlineId} of appeal case ${appealCaseId} of case ${caseId} to the court of appeals`,
    )

    return this.appealStatementDeadlineService.deliverStatementDeadlineToCourtOfAppeals(
      theCase,
      appealCase,
      statementDeadlineId,
      {
        extended: deliverDto.extended,
        deadline: deliverDto.deadline,
        grantedDate: deliverDto.grantedDate,
      },
      deliverDto.user,
    )
  }
}
