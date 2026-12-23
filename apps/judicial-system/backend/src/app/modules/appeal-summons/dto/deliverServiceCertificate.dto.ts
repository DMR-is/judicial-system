import { IsObject, IsOptional } from 'class-validator'

import { ApiPropertyOptional } from '@nestjs/swagger'

import type { User } from '@judicial/judicial-system/types'

// The police reporting the service of an appeal summons are not a user of the
// system, so the delivery their update queues carries no user.
export class DeliverServiceCertificateDto {
  @IsOptional()
  @IsObject()
  @ApiPropertyOptional({ type: Object })
  readonly user?: User
}
