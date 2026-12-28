import { Allow, IsEnum, IsOptional, IsString } from 'class-validator'

import { Field, ID, InputType } from '@nestjs/graphql'

import {
  AppealDecisionPartyRole,
  CaseAppealDecision,
} from '@judicial/judicial-system/types'

@InputType()
export class UpdateCaseAppealDecisionInput {
  @Allow()
  @Field(() => ID)
  readonly caseId!: string

  @Allow()
  @IsEnum(AppealDecisionPartyRole)
  @Field(() => AppealDecisionPartyRole)
  readonly partyRole!: AppealDecisionPartyRole

  // The defendant a DEFENDANT decision belongs to, required for one. The
  // prosecutor's decision names none.
  @Allow()
  @IsOptional()
  @Field(() => ID, { nullable: true })
  readonly defendantId?: string

  @Allow()
  @IsOptional()
  @IsEnum(CaseAppealDecision)
  @Field(() => CaseAppealDecision, { nullable: true })
  readonly decision?: CaseAppealDecision

  @Allow()
  @IsOptional()
  @IsString()
  @Field(() => String, { nullable: true })
  readonly announcement?: string
}
