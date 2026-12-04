import type { FC } from 'react'

import { Text } from '@judicial/island-ui/core'
import { TIME_FORMAT } from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'

interface Props {
  date: string | Date
  text?: string
  hideTime?: boolean
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'p'
}

const DateLabel: FC<Props> = ({ date, text, hideTime, as }) => {
  const formattedDate = formatDate(date, 'PPP')
  const formattedTime = `kl. ${formatDate(date, TIME_FORMAT)}`

  return (
    <Text as={as ?? 'h5'} variant="h5">
      {`${text ?? ''} ${formattedDate} ${!hideTime ? formattedTime : ''}`}
    </Text>
  )
}

export default DateLabel
