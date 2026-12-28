import { IsBoolean } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

export class UpdateAppealVerdictSupremeCourtAppealDto {
  @IsBoolean()
  @ApiProperty({ type: Boolean })
  readonly isAppealedToSupremeCourt!: boolean
}
