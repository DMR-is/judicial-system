import { IsEnum, IsNotEmpty } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { SubpoenaNotificationType } from '@judicial/judicial-system/types'

export class SubpoenaNotificationDto {
  @IsNotEmpty()
  @IsEnum(SubpoenaNotificationType)
  @ApiProperty({ enum: SubpoenaNotificationType })
  readonly type!: SubpoenaNotificationType
}
