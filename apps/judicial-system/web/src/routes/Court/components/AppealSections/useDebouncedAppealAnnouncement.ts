import { useContext } from 'react'

import { FormContext } from '@judicial/judicial-system-web/src/components'
import { useDebouncedField } from '@judicial/judicial-system-web/src/utils/hooks'
import useCaseAppealDecision from '@judicial/judicial-system-web/src/utils/hooks/useCaseAppealDecision'
import type { CaseLevelAppealParty } from '@judicial/judicial-system-web/src/utils/utils'
import {
  caseLevelAppealAnnouncement,
  withCaseLevelAppealDecision,
} from '@judicial/judicial-system-web/src/utils/utils'

export interface DebouncedAppealAnnouncement {
  value: string
  onChange: (value: string) => void
  onBlur: () => void
  // Drops the typed text and shows the stored announcement again
  reset: () => void
}

// Debounced free-text appeal-announcement input that persists through the
// case-level appeal-decision mutation, reading and optimistically updating the
// case-level appeal_decision row of the given party - the prosecution, or one
// defendant.
const useDebouncedAppealAnnouncement = (
  party: CaseLevelAppealParty,
  delay = 500,
): DebouncedAppealAnnouncement => {
  const { workingCase, setWorkingCase } = useContext(FormContext)
  const { updateCaseAppealDecision } = useCaseAppealDecision()

  // An emptied field is persisted like any other value. The announcement is
  // nullable and clearing it is a real edit - the sibling paths already write
  // it (the ruling-order card on blur, and picking a non-APPEAL decision,
  // which clears the autofilled text). Skipping it would leave the row holding
  // text the judge deleted, restored on the next reload. useDebouncedField
  // persists an empty value unless the field declares validations.
  const { value, onChange, onBlur, reset } = useDebouncedField({
    value: caseLevelAppealAnnouncement(
      workingCase.appealDecisions,
      party.partyRole,
      party.defendantId,
    ),
    delay,
    onChange: (announcement) =>
      setWorkingCase((prev) => ({
        ...prev,
        appealDecisions: withCaseLevelAppealDecision(
          prev.appealDecisions,
          party,
          { announcement },
        ),
      })),
    onSave: (announcement) =>
      updateCaseAppealDecision({
        caseId: workingCase.id,
        partyRole: party.partyRole,
        defendantId: party.defendantId,
        announcement,
      }),
  })

  return { value, onChange, onBlur, reset }
}

export default useDebouncedAppealAnnouncement
