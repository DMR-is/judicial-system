import { Field, ID, ObjectType } from '@nestjs/graphql'
import { CacheField } from '@judicial/nest/graphql'
import { SystemMetadata } from '@judicial/shared/types'
import { IStatistics } from '../generated/contentfulTypes'
import { Statistic, mapStatistic } from './statistic.model'

@ObjectType()
export class Statistics {
  @Field(() => ID)
  id!: string

  @Field()
  title?: string

  @CacheField(() => [Statistic])
  statistics!: Statistic[]
}

export const mapStatistics = ({
  fields,
  sys,
}: IStatistics): SystemMetadata<Statistics> => ({
  typename: 'Statistics',
  id: sys.id,
  title: fields.title ?? '',
  statistics: (fields.statistics ?? []).map(mapStatistic),
})
