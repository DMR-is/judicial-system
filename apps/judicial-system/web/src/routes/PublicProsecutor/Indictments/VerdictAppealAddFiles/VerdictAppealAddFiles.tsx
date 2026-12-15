import { useContext } from 'react'

import { Text } from '@judicial/island-ui/core'
import { canSendVerdictAppealCaseFiles } from '@judicial/judicial-system/types'
import {
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import DateLabel from '@judicial/judicial-system-web/src/components/DateLabel/DateLabel'
import SharedVerdictAppealAddFiles from '@judicial/judicial-system-web/src/routes/Shared/VerdictAppealAddFiles/VerdictAppealAddFiles'

import { getVerdictAppealAddFilesCaseNumber } from './VerdictAppealAddFiles.logic'

/**
 * Where the public prosecution office sends files in a verdict appeal to the
 * court of appeals. The court and the parties are told once at least one of
 * them is in. The user is sent back to the overview when they may not send
 * them, as the office's appeal registration does.
 */
const VerdictAppealAddFiles = () => {
  const { workingCase } = useContext(FormContext)
  const { user } = useContext(UserContext)

  const caseNumber = getVerdictAppealAddFilesCaseNumber(workingCase)

  return (
    <SharedVerdictAppealAddFiles
      sender="publicProsecutionOffice"
      maySend={canSendVerdictAppealCaseFiles(
        user,
        workingCase.verdictAppealCase,
      )}
      header={
        <>
          {caseNumber && (
            <Text variant="h2" as="h2">
              {`Mál nr. ${caseNumber}`}
            </Text>
          )}
          {workingCase.rulingDate && (
            <DateLabel
              text="Dómsuppkvaðning"
              date={workingCase.rulingDate}
              hideTime
              as="h3"
            />
          )}
        </>
      }
    />
  )
}

export default VerdictAppealAddFiles
