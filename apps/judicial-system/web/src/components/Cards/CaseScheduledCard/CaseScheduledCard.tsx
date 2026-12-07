import type { FC } from 'react'
import { useIntl } from 'react-intl'

import { Text } from '@judicial/island-ui/core'
import { formatDate } from '@judicial/judicial-system/formatters'
import IconCard from '@judicial/judicial-system-web/src/components/Cards/IconCard/IconCard'
import type { Institution } from '@judicial/judicial-system-web/src/graphql/schema'

import { strings } from './CaseScheduledCard.strings'

interface Props {
  court: Institution
  courtDate: string
  courtRoom?: string | null
  title?: string | null
}

const CaseScheduledCard: FC<Props> = (props) => {
  const { court, courtDate, courtRoom, title } = props
  const { formatMessage } = useIntl()

  return (
    <IconCard
      data={[
        {
          title: title ?? strings.scheduled,
          value: (
            <>
              <Text variant="eyebrow" marginBottom={1} marginTop={2}>
                {formatDate(courtDate, 'PPPp')}
              </Text>
              {<Text>{court.name}</Text>}
              <Text>
                {formatMessage(
                  { id: strings.courtRoom, defaultMessage: strings.courtRoom },
                  {
                    courtRoom: courtRoom || 'NONE', // Must use || because courtRoom can be an empty string
                  },
                )}
              </Text>
            </>
          ),
        },
      ]}
      icon="calendar"
    />
  )
}

export default CaseScheduledCard
