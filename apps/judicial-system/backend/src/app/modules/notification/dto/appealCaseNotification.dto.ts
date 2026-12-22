import { Type } from 'class-transformer'
import {
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import type { User } from '@judicial/judicial-system/types'
import {
  AppealCaseNotificationType,
  AppealCourtSessionType,
} from '@judicial/judicial-system/types'

// A session as it stood when it was cancelled. The row is gone by the time
// the message runs, so the mail about it has to be told what it was.
export class AppealCourtSessionNotificationDto {
  @IsEnum(AppealCourtSessionType)
  @ApiProperty({ enum: AppealCourtSessionType })
  readonly sessionType!: AppealCourtSessionType

  @Type(() => Date)
  @IsDate()
  @ApiProperty({ type: Date })
  readonly sessionDate!: Date

  // Absent when the court had not given the session a room
  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ type: String })
  readonly courtRoom?: string
}

export class AppealCaseNotificationDto {
  // The user whose action the notification is about. Absent when no user
  // acted, as when a court session was read from the court's agenda.
  @IsOptional()
  @IsObject()
  @ApiPropertyOptional({ type: Object })
  readonly user?: User

  @IsNotEmpty()
  @IsEnum(AppealCaseNotificationType)
  @ApiProperty({ enum: AppealCaseNotificationType })
  readonly type!: AppealCaseNotificationType

  // The ids of the users that should receive the notification. Used to limit
  // recipients to a specific subset (e.g. only newly assigned appeal judges).
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ApiPropertyOptional({ type: String, isArray: true })
  readonly userIds?: string[]

  // The court session the notification is about, for the session types.
  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ type: String })
  readonly appealCourtSessionId?: string

  // The session a cancellation notification is about.
  @IsOptional()
  @ValidateNested()
  @Type(() => AppealCourtSessionNotificationDto)
  @ApiPropertyOptional({ type: AppealCourtSessionNotificationDto })
  readonly appealCourtSession?: AppealCourtSessionNotificationDto

  // The party a statement deadline notification is about: a defendant, a
  // civil claimant, or the prosecution when neither is named.
  @IsOptional()
  @IsUUID()
  @ApiPropertyOptional({ type: String })
  readonly defendantId?: string

  @IsOptional()
  @IsUUID()
  @ApiPropertyOptional({ type: String })
  readonly civilClaimantId?: string
}
