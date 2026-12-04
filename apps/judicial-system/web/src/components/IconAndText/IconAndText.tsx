import type { FC } from 'react'

import type { IconMapIcon } from '@judicial/island-ui/core'
import { Box, Icon, Text } from '@judicial/island-ui/core'
import type { Colors } from '@judicial/island-ui/theme'

interface Props {
  icon: IconMapIcon
  iconColor: Colors
  message: string
}

const IconAndText: FC<Props> = (props) => {
  const { icon, iconColor, message } = props

  return (
    <Box display="flex" alignItems="center" paddingY={1}>
      <Box display="flex" marginRight={1}>
        <Icon icon={icon} color={iconColor} size="large" />
      </Box>
      <Text variant="h5">{message}</Text>
    </Box>
  )
}

export default IconAndText
