import { Field, InputType } from '@nestjs/graphql'
import type { ElasticsearchIndexLocale } from '@judicial/content-search-index-manager'

@InputType()
export class GetWebChatInput {
  @Field(() => String)
  lang: ElasticsearchIndexLocale = 'is'

  @Field(() => [String])
  displayLocationIds!: string[]
}
