import { useIntl } from 'react-intl'

import { Icon, Text } from '@judicial/island-ui/core'
import { formatDate } from '@judicial/judicial-system/formatters'
import { signedDocument } from '@judicial/judicial-system-web/messages'

import * as styles from './SignedDocument.css'

interface Props {
  signatory?: string | null
  signingDate?: string | null
}

const SignedDocument = (props: Props) => {
  const { formatMessage } = useIntl()
  const { signatory, signingDate } = props

  return (
    <div className={styles.container}>
      <div className={styles.textContainer}>
        <Text>
          {formatMessage(
            { id: signedDocument, defaultMessage: signedDocument },
            {
              date: formatDate(signingDate),
              time: formatDate(signingDate, 'HH:mm'),
            },
          )}
        </Text>
        <Text variant="small">{signatory}</Text>
      </div>
      <Icon icon="checkmark" size="large" color="mint600"></Icon>
    </div>
  )
}

export default SignedDocument
