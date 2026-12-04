import { useContext } from 'react'

import { AlertMessage } from '@judicial/island-ui/core'
import { isRequestCase } from '@judicial/judicial-system/types'
import {
  FormContext,
  MarkdownWrapper,
} from '@judicial/judicial-system-web/src/components'

const RulingModifiedAlert = () => {
  const { workingCase } = useContext(FormContext)

  return workingCase.rulingModifiedHistory ? (
    <AlertMessage
      type="info"
      title={
        isRequestCase(workingCase.type)
          ? 'Úrskurður leiðréttur'
          : 'Mál leiðrétt'
      }
      message={
        <MarkdownWrapper
          markdown={workingCase.rulingModifiedHistory}
          textProps={{ variant: 'small' }}
        />
      }
    />
  ) : null
}

export default RulingModifiedAlert
