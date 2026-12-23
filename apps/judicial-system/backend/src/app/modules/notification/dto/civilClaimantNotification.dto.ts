import {
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsUUID,
} from 'class-validator'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import {
  CivilClaimantNotificationType,
  type User,
} from '@judicial/judicial-system/types'

export class CivilClaimantNotificationDto {
  @IsNotEmpty()
  @IsEnum(CivilClaimantNotificationType)
  @ApiProperty({ enum: CivilClaimantNotificationType })
  readonly type!: CivilClaimantNotificationType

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
