import { Field, ID, ObjectType } from '@nestjs/graphql'
import { ElasticsearchIndexLocale } from '@judicial/content-search-index-manager'
import { CacheField } from '@judicial/nest/graphql'
import { SystemMetadata } from '@judicial/shared/types'
import { ILatestEventsSlice } from '../generated/contentfulTypes'
import { mapOrganization } from './organization.model'
import { GetEventsInput } from '../dto/getEvents.input'
import { Event as EventModel } from './event.model'

@ObjectType()
export class LatestEventsSlice {
  @Field(() => ID)
  id!: string

  @Field()
  title?: string

  @Field(() => String, { nullable: true })
  organizationSlug?: string | null

  @CacheField(() => [EventModel])
  events!: GetEventsInput
}

export const mapLatestEventsSlice = ({
  fields,
  sys,
}: ILatestEventsSlice): SystemMetadata<LatestEventsSlice> => {
  const organizationSlug = fields.organization
    ? mapOrganization(fields.organization).slug
    : null

  return {
    typename: 'LatestEventsSlice',
    id: sys.id,
    title: fields.title ?? '',
    organizationSlug,
    events: {
      lang:
        sys.locale === 'is-IS'
          ? 'is'
          : (sys.locale as ElasticsearchIndexLocale),
      size: 4,
      order: 'asc',
      organization: organizationSlug ?? undefined,
    },
  }
}
