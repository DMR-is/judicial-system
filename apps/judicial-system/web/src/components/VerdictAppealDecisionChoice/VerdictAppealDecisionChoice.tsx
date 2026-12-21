import type { FC } from 'react'
import { useContext } from 'react'

import { RadioButton } from '@judicial/island-ui/core'
import { getDefendantVerdictAppealDecisionLabel } from '@judicial/judicial-system/formatters'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import RadioGroup from '@judicial/judicial-system-web/src/components/RadioGroup/RadioGroup'
import type {
  Defendant,
  Verdict,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { VerdictAppealDecision } from '@judicial/judicial-system-web/src/graphql/schema'
import useVerdict from '@judicial/judicial-system-web/src/utils/hooks/useVerdict'

import * as styles from './VerdictAppealDecisionChoice.css'

interface Props {
  defendant: Defendant
  verdict: Verdict
  disabled?: boolean
}

const VerdictAppealDecisionChoice: FC<Props> = (props) => {
  const { defendant, verdict, disabled } = props
  const { setAndSendVerdictToServer } = useVerdict()
  const { workingCase, setWorkingCase } = useContext(FormContext)

  return (
    <RadioGroup
      legend="Afstaða dómfellda til dóms"
      hideLegend
      className={styles.gridRow}
    >
      {/* In the order the design draws them: accept, then take the appeal
          period. */}
      <RadioButton
        id={`defendant-${defendant.id}-verdict-appeal-decision-accept`}
        name={`defendant-${defendant.id}-verdict-appeal-decision`}
        checked={verdict.appealDecision === VerdictAppealDecision.ACCEPT}
        onChange={() => {
          setAndSendVerdictToServer(
            {
              defendantId: defendant.id,
              caseId: workingCase.id,
              appealDecision: VerdictAppealDecision.ACCEPT,
            },
            setWorkingCase,
          )
        }}
        large
        backgroundColor="white"
        label={getDefendantVerdictAppealDecisionLabel(
          VerdictAppealDecision.ACCEPT,
        )}
        disabled={disabled}
      />
      <RadioButton
        id={`defendant-${defendant.id}-verdict-appeal-decision-postpone`}
        name={`defendant-${defendant.id}-verdict-appeal-decision`}
        checked={verdict.appealDecision === VerdictAppealDecision.POSTPONE}
        onChange={() => {
          setAndSendVerdictToServer(
            {
              defendantId: defendant.id,
              caseId: workingCase.id,
              appealDecision: VerdictAppealDecision.POSTPONE,
            },
            setWorkingCase,
          )
        }}
        large
        backgroundColor="white"
        label={getDefendantVerdictAppealDecisionLabel(
          VerdictAppealDecision.POSTPONE,
        )}
        disabled={disabled}
      />
    </RadioGroup>
  )
}

export default VerdictAppealDecisionChoice
