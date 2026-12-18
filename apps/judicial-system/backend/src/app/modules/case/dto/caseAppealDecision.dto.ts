import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import {
  AppealDecisionPartyRole,
  CaseAppealDecision,
} from '@judicial/judicial-system/types'

// A case-level appeal decision (request cases): the prosecutor's decision, or
// the decision of one defendant. A defendant decision without a defendant is
// the collective decision recorded before decisions were kept per defendant,
// still accepted from clients that predate them.
export class CaseAppealDecisionDto {
  @IsNotEmpty()
  @IsEnum(AppealDecisionPartyRole)
  @ApiProperty({ enum: AppealDecisionPartyRole })
  readonly partyRole!: AppealDecisionPartyRole

  @IsOptional()
  @IsUUID()
  @ApiPropertyOptional({ type: String })
  readonly defendantId?: string

  // Optional so an announcement can be entered before a decision is picked.
  @IsOptional()
  @IsEnum(CaseAppealDecision)
  @ApiPropertyOptional({ enum: CaseAppealDecision })
  readonly decision?: CaseAppealDecision

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ type: String })
  readonly announcement?: string
}
