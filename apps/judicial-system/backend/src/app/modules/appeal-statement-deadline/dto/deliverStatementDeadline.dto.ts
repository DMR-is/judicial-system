import { Type } from 'class-transformer'
import { IsBoolean, IsDate, IsOptional } from 'class-validator'

import { ApiPropertyOptional } from '@nestjs/swagger'

import { DeliverDto } from '../../case/dto/deliver.dto'

// The values of the grant the message is about, so a delayed or retried
// delivery still tells the robot of that grant and not of what the row holds
// by then. A message queued when the case number is registered carries the
// deadline as it stood then, as a first deadline. A message with none of them
// is sent as a first deadline from the row.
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
