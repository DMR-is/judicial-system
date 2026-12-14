import { IsObject, IsOptional } from 'class-validator'

import { ApiPropertyOptional } from '@nestjs/swagger'

import type { User } from '@judicial/judicial-system/types'

// A defendant changing their own details through the digital mailbox is not a
// user of the system, so the delivery that change queues carries no user.
export class DeliverDefendantToCourtOfAppealsDto {
  @IsOptional()
  @IsObject()
  @ApiPropertyOptional({ type: Object })
  readonly user?: User
}
