import { Field, ID, ObjectType } from '@nestjs/graphql'
import { CacheField } from '@judicial/nest/graphql'
import { SystemMetadata } from '@judicial/shared/types'
import { ICardSection } from '../generated/contentfulTypes'
import { LinkCard, mapLinkCard } from './linkCard.model'

@ObjectType()
export class LinkCardSection {
  @Field(() => ID)
  id!: string

  @Field()
  title?: string

  @CacheField(() => [LinkCard])
  cards!: LinkCard[]
}

export const mapLinkCardSection = ({
  fields,
  sys,
}: ICardSection): SystemMetadata<LinkCardSection> => ({
  typename: 'LinkCardSection',
  id: sys.id,
  title: fields.title ?? '',
  cards: (fields.cards ?? []).map(mapLinkCard),
})
