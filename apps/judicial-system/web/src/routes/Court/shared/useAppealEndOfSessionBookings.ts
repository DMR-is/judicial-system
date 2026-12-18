import { useContext, useRef } from 'react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import type { CaseAppealDecision } from '@judicial/judicial-system-web/src/graphql/schema'
import { useDebouncedInput } from '@judicial/judicial-system-web/src/utils/hooks'
import type { CaseLevelAppealParty } from '@judicial/judicial-system-web/src/utils/utils'
import {
  caseLevelAppealDecision,
  withCaseLevelAppealDecision,
} from '@judicial/judicial-system-web/src/utils/utils'
import { isNullOrUndefined } from '@judicial/judicial-system-web/src/utils/validate'

import { populateEndOfCourtSessionBookingsIntro } from './populateEndOfCourtSessionBookingsIntro'

// A change to one party's in-court appeal decision or announcement: the
// prosecution's, or one defendant's.
export interface AppealChange extends CaseLevelAppealParty {
  decision?: CaseAppealDecision
  announcement?: string
}

const toPatch = (decision?: CaseAppealDecision, announcement?: string) => ({
  ...(!isNullOrUndefined(decision) ? { decision } : {}),
  ...(!isNullOrUndefined(announcement) ? { announcement } : {}),
})

// A decision change is reported once its save resolves, and carries the
// announcement the decision autofilled at click time. The working case got
// that announcement with the decision, optimistically, so when it already
// holds the decision its announcement is at least as new: the autofill, or
// what was typed while the save was pending. The reported one is then dropped.
const withAppealChange = (
  workingCase: WorkingCase,
  change: AppealChange,
): WorkingCase => {
  const { partyRole, defendantId, decision, announcement } = change

  if (isNullOrUndefined(decision) && isNullOrUndefined(announcement)) {
    return workingCase
  }

  const isDecisionAlreadyApplied =
    !isNullOrUndefined(decision) &&
    caseLevelAppealDecision(
      workingCase.appealDecisions,
      partyRole,
      defendantId,
    ) === decision

  return {
    ...workingCase,
    appealDecisions: withCaseLevelAppealDecision(
      workingCase.appealDecisions,
      { partyRole, defendantId },
      toPatch(decision, isDecisionAlreadyApplied ? undefined : announcement),
    ),
  }
}

// Regenerates the end of session bookings text whenever an appeal decision or
// announcement changes, and writes it through the same debounced input that
// drives the bookings textarea, so the field has a single save stream. Typing
// in an announcement updates the text at once and persists it after the
// debounce; picking a decision persists it right away.
const useAppealEndOfSessionBookings = (
  populateExtra?: (
    workingCase: WorkingCase,
    endOfSessionBookings: string[],
  ) => void,
) => {
  const { workingCase } = useContext(FormContext)
  // A decision change arrives after its save resolves, through a callback
  // captured at click time, so the text is built from the latest working case
  // rather than the one in that callback's closure.
  const workingCaseRef = useRef(workingCase)
  workingCaseRef.current = workingCase
  const endOfSessionBookingsInput = useDebouncedInput(
    'endOfSessionBookings',
    [],
  )

  const onAppealChange = (change: AppealChange) => {
    const updatedCase = withAppealChange(workingCaseRef.current, change)
    const endOfSessionBookings: string[] = []

    populateEndOfCourtSessionBookingsIntro(updatedCase, endOfSessionBookings)
    populateExtra?.(updatedCase, endOfSessionBookings)

    if (endOfSessionBookings.length === 0) {
      return
    }

    endOfSessionBookingsInput.onChange(endOfSessionBookings.join(''))

    const isDecisionChange = !isNullOrUndefined(change.decision)

    if (isDecisionChange) {
      endOfSessionBookingsInput.flush()
    }
  }

  const onAnnouncementBlur = () => endOfSessionBookingsInput.flush()

  return { endOfSessionBookingsInput, onAppealChange, onAnnouncementBlur }
}

export default useAppealEndOfSessionBookings
