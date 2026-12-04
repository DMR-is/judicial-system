import type { FC } from 'react'

import type { TagVariant } from '@judicial/island-ui/core'
import { Tag } from '@judicial/island-ui/core'

interface Props {
  color: TagVariant
  text: string
}

const CaseTag: FC<Props> = ({ color, text }) => {
  return (
    <Tag outlined disabled truncate variant={color}>
      {text}
    </Tag>
  )
}

export default CaseTag
