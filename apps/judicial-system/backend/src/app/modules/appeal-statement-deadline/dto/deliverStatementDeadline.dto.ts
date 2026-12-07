import { Type } from 'class-transformer'
import { IsBoolean, IsDate, IsOptional } from 'class-validator'

import { ApiPropertyOptional } from '@nestjs/swagger'

import { DeliverDto } from '../../case/dto/deliver.dto'

// The values of the grant the message is about, sent with the message queued
// when a deadline is given or extended, so a delayed or retried delivery still
// tells the robot of that grant and not of what the row holds by then. The
// messages queued when the case number is registered carry none of them, and
// the deadline is then sent as a first deadline from the row.
export class DeliverStatementDeadlineDto extends DeliverDto {
  @IsOptional()
  @IsBoolean()
  @ApiPropertyOptional({ type: Boolean })
  readonly extended?: boolean

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @ApiPropertyOptional({ type: Date })
  readonly deadline?: Date

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @ApiPropertyOptional({ type: Date })
  readonly grantedDate?: Date
}
