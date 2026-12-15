import { useContext } from 'react'

import { Text } from '@judicial/island-ui/core'
import { canSendDistrictCourtVerdictAppealCaseFiles } from '@judicial/judicial-system/types'
import {
  FormContext,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import DateLabel from '@judicial/judicial-system-web/src/components/DateLabel/DateLabel'
import {
  getEarliestStandingAppealDate,
  getStandingAppealSummonsDefendants,
} from '@judicial/judicial-system-web/src/routes/PublicProsecutor/Indictments/AppealSummons/AppealSummons.logic'
import SharedVerdictAppealAddFiles from '@judicial/judicial-system-web/src/routes/Shared/VerdictAppealAddFiles/VerdictAppealAddFiles'

/**
 * Where the district court sends the files of a verdict appeal that the public
 * prosecution office asked for when it sent an appeal summons to the court of
 * appeals. The office is told once at least one of them is in. The user is
 * sent back to the completed case when they may not send them.
 */
const VerdictAppealAddFiles = () => {
  const { workingCase } = useContext(FormContext)
  const { user } = useContext(UserContext)

  // When the verdict was first appealed, the same date the appeal summons
  // screen shows: the earliest standing appeal of any defendant.
  const appealDate = getEarliestStandingAppealDate(
    getStandingAppealSummonsDefendants(workingCase),
  )

  return (
    <SharedVerdictAppealAddFiles
      sender="districtCourt"
      maySend={canSendDistrictCourtVerdictAppealCaseFiles(
        user,
        workingCase.verdictAppealCase,
      )}
      header={
        <>
          {workingCase.courtCaseNumber && (
            <Text variant="h2" as="h2">
              {`Mál nr. ${workingCase.courtCaseNumber}`}
            </Text>
          )}
          {workingCase.rulingDate && (
            <DateLabel
              text="Máli lokið"
              date={workingCase.rulingDate}
              hideTime
              as="h3"
            />
          )}
          {appealDate && (
            <DateLabel text="Dómi áfrýjað" date={appealDate} hideTime as="h3" />
          )}
        </>
      }
    />
  )
}

export default VerdictAppealAddFiles
