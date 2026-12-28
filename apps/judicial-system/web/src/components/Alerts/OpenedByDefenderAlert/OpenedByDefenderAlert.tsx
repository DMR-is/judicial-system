import type { FC } from 'react'

import { AlertMessage, Box } from '@judicial/island-ui/core'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'

import { getOpenedByDefenderMessage } from './OpenedByDefenderAlert.logic'

interface Props {
  workingCase: WorkingCase
}

const OpenedByDefenderAlert: FC<Props> = ({ workingCase }) => {
  const message = getOpenedByDefenderMessage(workingCase)

  return message ? (
    <Box marginBottom={5}>
      <AlertMessage
        title="Mál opnað af verjanda"
        message={message}
        type="info"
        testid="alertMessageOpenedByDefender"
      />
    </Box>
  ) : null
}

export default OpenedByDefenderAlert
