import { AlertMessage, Box, Text } from '@judicial/island-ui/core'

export type ServiceStatusBannerProps = {
  type: 'info' | 'success' | 'error'
  title: string
  message: string
  details?: string[]
}

// A service status banner. Further lines, such as who served the document
// and the police comment, go under the message one per line.
const ServiceStatusBanner = ({
  type,
  title,
  message,
  details,
}: ServiceStatusBannerProps) => (
  <AlertMessage
    type={type}
    title={title}
    message={
      details && details.length > 0 ? (
        <Box>
          {[message, ...details].map((line) => (
            <Text variant="small" key={line}>
              {line}
            </Text>
          ))}
        </Box>
      ) : (
        message
      )
    }
  />
)

export default ServiceStatusBanner
