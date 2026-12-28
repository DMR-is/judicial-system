import { IsEnum, IsNotEmpty } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { AppealCaseNotificationType } from '@judicial/judicial-system/types'

// Appeal case notifications that can be initiated directly from the frontend.
export enum UserInitiatedAppealNotificationType {
  APPEAL_CASE_FILES_UPDATED = AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
  DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT = AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
  VERDICT_APPEAL_ADDITIONAL_FILES_SENT = AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
  VERDICT_APPEAL_FILES_SENT = AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT,
}

export class AppealNotificationDto {
  @IsNotEmpty()
  @IsEnum(UserInitiatedAppealNotificationType)
  @ApiProperty({ enum: UserInitiatedAppealNotificationType })
  readonly type!: UserInitiatedAppealNotificationType
}
