import { Field, ID, ObjectType } from '@nestjs/graphql'
import { CacheField } from '@judicial/nest/graphql'
import { SystemMetadata } from '@judicial/shared/types'
import { IStorySection } from '../generated/contentfulTypes'
import { Story, mapStory } from './story.model'

@ObjectType()
export class StorySlice {
  @Field(() => ID)
  id!: string

  @Field()
  readMoreText?: string

  @CacheField(() => [Story])
  stories!: Story[]
}

export const mapStorySlice = ({
  fields,
  sys,
}: IStorySection): SystemMetadata<StorySlice> => ({
  typename: 'StorySlice',
  id: sys.id,
  readMoreText: fields.readMoreText ?? '',
  stories: (fields.stories ?? []).map(mapStory),
})
