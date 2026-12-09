import { ApiProperty } from '@nestjs/swagger'

import { CasePoliceState } from '@judicial/judicial-system/types'

export class CasePoliceStateResponse {
  @ApiProperty({ enum: CasePoliceState })
  state!: CasePoliceState
}
