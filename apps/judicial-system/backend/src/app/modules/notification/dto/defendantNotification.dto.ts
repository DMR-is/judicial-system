import {
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsUUID,
} from 'class-validator'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import type { User } from '@judicial/judicial-system/types'
import { DefendantNotificationType } from '@judicial/judicial-system/types'

export class DefendantNotificationDto {
  @IsNotEmpty()
  @IsEnum(DefendantNotificationType)
  @ApiProperty({ enum: DefendantNotificationType })
  readonly type!: DefendantNotificationType

  @IsOptional()
  @IsObject()
  @ApiPropertyOptional({ type: Object })
  readonly user?: User

  // The confirmation an APPEAL_ADVOCATE_REPLACED notification answers for.
  @IsOptional()
  @IsUUID()
  @ApiPropertyOptional({ type: String })
  readonly appealEventLogId?: string
}
