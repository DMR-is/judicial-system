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

  // The defendant a DEFENDANT decision belongs to. Left out, the decision is
  // the collective one recorded before decisions were kept per defendant.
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
