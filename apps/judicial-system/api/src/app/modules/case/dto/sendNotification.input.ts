import { Allow } from 'class-validator'

import { Field, ID, InputType } from '@nestjs/graphql'

import { TrackedNotificationType } from '@judicial/judicial-system/types'

@InputType()
export class SendNotificationInput {
  @Allow()
  @Field(() => ID)
  readonly caseId!: string

  @Allow()
  @Field(() => TrackedNotificationType)
  readonly type!: TrackedNotificationType
}
