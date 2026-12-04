import { IsEnum, IsNotEmpty } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { VerdictAppealDecision } from '@judicial/judicial-system/types'

export class UpdateVerdictAppealDecisionDto {
  @IsNotEmpty()
  @IsEnum(VerdictAppealDecision)
  @ApiProperty({ enum: VerdictAppealDecision })
  verdictAppealDecision!: VerdictAppealDecision
}
