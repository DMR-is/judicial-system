import { Int, ObjectType } from '@nestjs/graphql'
import { CacheField } from '@judicial/nest/graphql'
import { EnhancedAsset } from './enhancedAsset.model'

@ObjectType()
export class EnhancedAssetSearchResult {
  @CacheField(() => [EnhancedAsset])
  items!: EnhancedAsset[]

  @CacheField(() => Int)
  total!: number
}
