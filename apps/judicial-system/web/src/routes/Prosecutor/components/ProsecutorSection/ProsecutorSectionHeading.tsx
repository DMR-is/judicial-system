import type { FC } from 'react'

import { Box, Tooltip } from '@judicial/island-ui/core'
import { SectionHeading } from '@judicial/judicial-system-web/src/components'

import { strings } from './ProsecutorSectionHeading.strings'

interface Props {
  isIndictment?: boolean
}

const ProsecutorSectionHeading: FC<Props> = ({ isIndictment = false }) => {
  return (
    <SectionHeading
      title={`${strings.title} `}
      tooltip={
        <Box component="span" data-testid="prosecutor-tooltip">
          <Tooltip
            text={isIndictment ? strings.indictmentTooltip : strings.tooltip}
          />
        </Box>
      }
    />
  )
}

export default ProsecutorSectionHeading
