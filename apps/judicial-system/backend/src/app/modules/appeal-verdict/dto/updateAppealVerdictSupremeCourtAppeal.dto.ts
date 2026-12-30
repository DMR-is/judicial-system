import { Type } from 'class-transformer'
import { IsDate, ValidateIf } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

export class UpdateAppealVerdictSupremeCourtAppealDto {
  // Null removes the appeal. The key itself has to be there, so that a request
  // that leaves it out does not remove an appeal by accident.
  @ValidateIf((_, value) => value !== null)
  @Type(() => Date)
  @IsDate()
  @ApiProperty({ type: Date, nullable: true })
  readonly appealDate!: Date | null
}
