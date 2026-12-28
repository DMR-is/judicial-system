import type { FC } from 'react'
import { useState } from 'react'

import { Text } from '@judicial/island-ui/core'
import { Modal } from '@judicial/judicial-system-web/src/components'
import type {
  AppealRulingType,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { useDefendants } from '@judicial/judicial-system-web/src/utils/hooks'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'

import { getAppealVerdictReviewDecisionLabel } from './AppealVerdictReview.logic'

interface Props {
  caseId: string
  // The defendants whose decision changed - the only ones saved.
  changedDefendants: Defendant[]
  // What the court of appeals issued, which words the decisions.
  appealRulingType: AppealRulingType | null | undefined
  onClose: () => void
  // Called once every changed decision has been saved.
  onConfirmed: () => void
}

/**
 * Confirms the decisions on the court of appeals verdict for the whole case
 * and saves the ones that changed, in one request: either every one of them
 * lands, or none does and the modal stays open.
 */
export const AppealVerdictReviewDecisionModal: FC<Props> = ({
  caseId,
  changedDefendants,
  appealRulingType,
  onClose,
  onConfirmed,
}) => {
  const { updateDefendants } = useDefendants()
  const [isSaving, setIsSaving] = useState(false)

  const handleConfirm = async () => {
    setIsSaving(true)

    const saved = await updateDefendants(
      caseId,
      changedDefendants.map((defendant) => ({
        defendantId: defendant.id,
        appealVerdictReviewDecision: defendant.appealVerdictReviewDecision,
      })),
    )

    setIsSaving(false)

    if (saved) {
      onConfirmed()
    }
  }

  return (
    <Modal
      title="Staðfesta ákvörðun"
      text={
        <div className={stack({ gap: 2 })}>
          <Text>Viltu staðfesta eftirfarandi ákvörðun:</Text>
          <div>
            {changedDefendants.map(
              (defendant) =>
                defendant.appealVerdictReviewDecision && (
                  <Text key={defendant.id}>
                    <strong>{`${defendant.name}: `}</strong>
                    {getAppealVerdictReviewDecisionLabel(
                      defendant.appealVerdictReviewDecision,
                      appealRulingType,
                    )}
                  </Text>
                ),
            )}
          </div>
        </div>
      }
      buttons={[
        { text: 'Til baka', onClick: onClose, variant: 'ghost' },
        { text: 'Staðfesta', onClick: handleConfirm },
      ]}
      // Nothing closes the modal while the save is on its way: closing does
      // not cancel it, and it would still leave the page once it landed.
      loading={isSaving}
      onClose={onClose}
    />
  )
}
