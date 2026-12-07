import { IsBoolean, IsOptional } from 'class-validator'

import { ApiPropertyOptional } from '@nestjs/swagger'

import { DeliverDto } from '../../case/dto/deliver.dto'

export class DeliverStatementDeadlineDto extends DeliverDto {
  // Set only on the message queued when a party's deadline is extended. A
  // deadline delivered with the rest when the case number is registered is
  // sent as a first deadline, whatever has happened to it since.
  @IsOptional()
  @IsBoolean()
  @ApiPropertyOptional({ type: Boolean })
  readonly extended?: boolean
}
