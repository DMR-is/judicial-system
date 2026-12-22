import { Field, ID, ObjectType, registerEnumType } from '@nestjs/graphql'

import { AppealCourtSessionType } from '@judicial/judicial-system/types'

registerEnumType(AppealCourtSessionType, { name: 'AppealCourtSessionType' })

// A session the court of appeals has called in a verdict appeal.
@ObjectType()
export class AppealCourtSession {
  @Field(() => ID)
  readonly id!: string

  @Field(() => String, { nullable: true })
  readonly created?: string

  @Field(() => AppealCourtSessionType, { nullable: true })
  readonly sessionType?: AppealCourtSessionType

  @Field(() => String, { nullable: true })
  readonly sessionDate?: string

  @Field(() => String, { nullable: true })
  readonly courtRoom?: string

  // Set on a session read from the court's published agenda. Such a session
  // follows the agenda and cannot be changed by the court's users.
  @Field(() => String, { nullable: true })
  readonly bookingId?: string
}
