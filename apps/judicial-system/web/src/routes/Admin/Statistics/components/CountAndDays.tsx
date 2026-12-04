import { Box, Text } from '@judicial/island-ui/core'
import { theme } from '@judicial/island-ui/theme'
import { LabelValue } from '@judicial/judicial-system-web/src/components'

interface Props {
  label: string
  count?: number
  days?: number
}

const formatDays = (days: number) =>
  days < 1 ? '< 1 dagur' : `${days} ${days === 1 ? 'dagur' : 'dagar'}`

export const CountAndDays = ({ label, count, days }: Props) => (
  <Box
    background="blue100"
    borderRadius="large"
    display="flex"
    justifyContent="spaceBetween"
    alignItems="center"
  >
    <LabelValue label={label} value={count ?? 0} />

    {!!count && days !== undefined && (
      <>
        <Box flexGrow={1} marginX={2}>
          <div
            style={{
              height: '1px',
              borderBottom: `1px dotted ${theme.color.blue200}`,
              width: '100%',
            }}
          />
        </Box>
        <Text>
          <b>{formatDays(days)}</b>
        </Text>
      </>
    )}
  </Box>
)

export default CountAndDays
