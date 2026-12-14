import type { FC } from 'react'
import { useContext, useState } from 'react'
import { useIntl } from 'react-intl'

import { Input } from '@judicial/island-ui/core'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { replaceTabs } from '@judicial/judicial-system-web/src/utils/formatters'
import { useAppealCase } from '@judicial/judicial-system-web/src/utils/hooks'
import { applyAppealCaseUpdate } from '@judicial/judicial-system-web/src/utils/utils'
import { validate } from '@judicial/judicial-system-web/src/utils/validate'

import { withSavedAppealCaseNumber } from './CaseNumberInput.logic'
import { strings } from './CaseNumberInput.strings'

interface Props {
  // The appeal the number belongs to. The page decides which of the case's
  // appeals it is about, so the input takes it rather than resolving it.
  appealCase: AppealCase | null | undefined
}

const CaseNumberInput: FC<Props> = ({ appealCase }) => {
  const { formatMessage } = useIntl()
  const { workingCase, setWorkingCase } = useContext(FormContext)
  const [appealCaseNumberErrorMessage, setAppealCaseNumberErrorMessage] =
    useState<string>('')
  const { updateAppealCase } = useAppealCase()

  return (
    <Input
      name="appealCaseNumber"
      label={strings.caseNumberLabel}
      value={appealCase?.appealCaseNumber ?? ''}
      placeholder={formatMessage(
        {
          id: strings.caseNumberPlaceholder,
          defaultMessage: strings.caseNumberPlaceholder,
        },
        {
          year: new Date().getFullYear(),
        },
      )}
      errorMessage={appealCaseNumberErrorMessage}
      onChange={(event) => {
        const value = replaceTabs(event.target.value)

        if (appealCase?.id) {
          setWorkingCase((prev) =>
            applyAppealCaseUpdate(prev, appealCase.id, {
              appealCaseNumber: value,
            }),
          )
        }

        const { isValid, errorMessage } = validate([
          [value, ['empty', 'appeal-case-number-format']],
        ])

        if (isValid) {
          setAppealCaseNumberErrorMessage('')
        } else if (appealCaseNumberErrorMessage) {
          setAppealCaseNumberErrorMessage(errorMessage)
        }
      }}
      onBlur={async (event) => {
        const value = event.target.value

        const validationResult = validate([
          [value, ['empty', 'appeal-case-number-format']],
        ])

        if (validationResult.isValid) {
          setAppealCaseNumberErrorMessage('')

          const appealCaseId = appealCase?.id

          if (appealCaseId) {
            const savedAppealCase = await updateAppealCase(
              workingCase.id,
              appealCaseId,
              { appealCaseNumber: value },
            )

            setWorkingCase((prev) =>
              withSavedAppealCaseNumber(prev, appealCaseId, savedAppealCase),
            )
          }
        } else {
          setAppealCaseNumberErrorMessage(validationResult.errorMessage ?? '')
        }
      }}
      required
    />
  )
}

export default CaseNumberInput
