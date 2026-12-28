import type { FC } from 'react'
import { useContext } from 'react'

import { RadioButton } from '@judicial/island-ui/core'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import type {
  AppealRulingType,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealVerdictReviewDecision as Decision } from '@judicial/judicial-system-web/src/graphql/schema'
import * as styles from '@judicial/judicial-system-web/src/routes/PublicProsecutor/components/ReviewDecision/ReviewDecision.css'
import { useDefendants } from '@judicial/judicial-system-web/src/utils/hooks'

import { getAppealVerdictReviewDecisionLabel } from './AppealVerdictReview.logic'

interface Props {
  caseId: string
  defendant: Defendant
  // What the court of appeals issued, which words the two choices.
  appealRulingType: AppealRulingType | null | undefined
}

/**
 * One defendant's decision on the court of appeals verdict - take it to the
 * Supreme Court or accept it - as a radio pair. Only the working case changes
 * here; the decisions of the whole case are confirmed and saved together by
 * AppealVerdictReviewDecisionModal.
 */
export const AppealVerdictReviewDecision: FC<Props> = ({
  caseId,
  defendant,
  appealRulingType,
}) => {
  const { setWorkingCase } = useContext(FormContext)
  const { updateDefendantState } = useDefendants()

  return (
    <div className={styles.gridRow}>
      {[Decision.REQUEST_LEAVE_TO_APPEAL, Decision.ACCEPT].map((decision) => (
        <RadioButton
          key={decision}
          id={`appeal-verdict-review-${decision}-${defendant.id}`}
          // One name for the pair, so the two are one radio group.
          name={`appeal-verdict-review-${defendant.id}`}
          label={getAppealVerdictReviewDecisionLabel(
            decision,
            appealRulingType,
          )}
          value={decision}
          checked={defendant.appealVerdictReviewDecision === decision}
          onChange={() =>
            updateDefendantState(
              {
                caseId,
                defendantId: defendant.id,
                appealVerdictReviewDecision: decision,
              },
              setWorkingCase,
            )
          }
          backgroundColor="white"
          large
        />
      ))}
    </div>
  )
}
