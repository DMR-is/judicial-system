import { useContext } from 'react'

import { Text } from '@judicial/island-ui/core'
import { PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE } from '@judicial/judicial-system/consts'
import { canSendVerdictAppealCaseFiles } from '@judicial/judicial-system/types'
import {
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import DateLabel from '@judicial/judicial-system-web/src/components/DateLabel/DateLabel'
import {
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'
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
      overviewRoute={PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE}
      maySend={canSendVerdictAppealCaseFiles(
        user,
        workingCase.verdictAppealCase,
      )}
      caseFileCategory={CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE}
      notificationType={TrackedNotificationType.VERDICT_APPEAL_FILES_SENT}
      uploadInputName="verdictAppealProsecutionCaseFiles"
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
      modalText="Landsréttur og málflytjendur fá tilkynningu um ný gögn í málinu."
    />
  )
}

export default VerdictAppealAddFiles
