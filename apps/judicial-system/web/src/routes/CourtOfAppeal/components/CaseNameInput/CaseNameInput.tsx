import type { FC } from 'react'
import { useContext, useRef, useState } from 'react'

import { Input } from '@judicial/island-ui/core'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { getCourtOfAppealsCaseName } from '@judicial/judicial-system-web/src/utils/courtOfAppealsCaseName'
import { replaceTabs } from '@judicial/judicial-system-web/src/utils/formatters'
import { useAppealCase } from '@judicial/judicial-system-web/src/utils/hooks'
import { applyAppealCaseUpdate } from '@judicial/judicial-system-web/src/utils/utils'
import { validate } from '@judicial/judicial-system-web/src/utils/validate'

interface Props {
  // The appeal the name belongs to. The page decides which of the case's
  // appeals it is about, so the input takes it rather than resolving it.
  appealCase: AppealCase | null | undefined
}

/**
 * The name the Court of Appeals gives a verdict appeal. It opens on the name
 * the public prosecution office issued the appeal summons with, and what the
 * court saves here stays at the court: the summons keeps its own name.
 */
const CaseNameInput: FC<Props> = ({ appealCase }) => {
  const { workingCase, setWorkingCase } = useContext(FormContext)
  const [errorMessage, setErrorMessage] = useState<string>('')
  const { updateAppealCase } = useAppealCase()
  const caseName = getCourtOfAppealsCaseName(appealCase, workingCase.defendants)
  // The name as the server has it: read as the field is entered, unless it
  // holds a change that has not been saved, and moved on as each save is
  // sent. A name left as it was, or typed back to what it was, is not saved,
  // so an appeal the court has not renamed keeps following the name of the
  // summons. A save that fails puts it back, so the next time the field is
  // left the name is sent again.
  const savedCaseName = useRef<string | undefined>(undefined)
  const hasUnsavedChange = useRef(false)

  return (
    <Input
      name="courtOfAppealsCaseName"
      label="Heiti máls"
      value={caseName}
      placeholder="Skráðu inn heiti máls"
      errorMessage={errorMessage}
      onFocus={() => {
        if (!hasUnsavedChange.current) {
          savedCaseName.current = caseName.trim()
        }
      }}
      onChange={(event) => {
        const value = replaceTabs(event.target.value)

        hasUnsavedChange.current = true

        if (appealCase?.id) {
          setWorkingCase((prev) =>
            applyAppealCaseUpdate(prev, appealCase.id, {
              courtOfAppealsCaseName: value,
            }),
          )
        }

        if (validate([[value, ['empty']]]).isValid) {
          setErrorMessage('')
        }
      }}
      onBlur={async (event) => {
        const value = event.target.value.trim()
        const validationResult = validate([[value, ['empty']]])

        if (!validationResult.isValid) {
          setErrorMessage(validationResult.errorMessage ?? '')

          return
        }

        setErrorMessage('')

        if (!appealCase?.id || value === savedCaseName.current) {
          hasUnsavedChange.current = false

          return
        }

        // Moved on before the request returns, so a name changed again while
        // it is out is compared with the one on its way to the server.
        const previousCaseName = savedCaseName.current
        savedCaseName.current = value

        const savedAppealCase = await updateAppealCase(
          workingCase.id,
          appealCase.id,
          { courtOfAppealsCaseName: value },
        )

        if (savedAppealCase) {
          hasUnsavedChange.current = false
        } else if (savedCaseName.current === value) {
          savedCaseName.current = previousCaseName
        }
      }}
      required
    />
  )
}

export default CaseNameInput
