import type { IntlShape } from 'react-intl'

import { formatDate, formatDOB } from '@judicial/judicial-system/formatters'
import { isAcceptingCaseDecision } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  CaseDecision,
  CaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { strings } from './Ruling.strings'

export const getConclusionAutofill = (
  formatMessage: IntlShape['formatMessage'],
  workingCase: WorkingCase,
  decision: CaseDecision,
  defendant: Defendant,
  validToDate?: string | null,
  isCustodyIsolation?: boolean | null,
  isolationToDate?: string | null,
) => {
  const isolationEndsBeforeValidToDate =
    validToDate &&
    isolationToDate &&
    new Date(validToDate) > new Date(isolationToDate)

  const defendantDOB = formatDOB(
    defendant.nationalId,
    defendant.noNationalId,
    '',
  )

  return decision === CaseDecision.DISMISSING
    ? formatMessage(
        {
          id: strings.sections.conclusion.dismissingAutofill,
          defaultMessage: strings.sections.conclusion.dismissingAutofill,
        },
        {
          defendantName: defendant.name,
          isExtended:
            workingCase.parentCase &&
            isAcceptingCaseDecision(workingCase.parentCase.decision),
          caseType: workingCase.type,
        },
      )
    : decision === CaseDecision.REJECTING
    ? formatMessage(
        {
          id: strings.sections.conclusion.rejectingAutofill,
          defaultMessage: strings.sections.conclusion.rejectingAutofill,
        },
        {
          defendantName: defendant.name,
          defendantDOB: defendantDOB ? `, ${defendantDOB}, ` : ', ',
          isExtended:
            workingCase.parentCase &&
            isAcceptingCaseDecision(workingCase.parentCase.decision),
          caseType: workingCase.type,
        },
      )
    : formatMessage(
        {
          id: strings.sections.conclusion.acceptingAutofill,
          defaultMessage: strings.sections.conclusion.acceptingAutofill,
        },
        {
          defendantName: defendant.name,
          defendantDOB: defendantDOB ? `, ${defendantDOB}, ` : ', ',
          isExtended:
            workingCase.parentCase &&
            isAcceptingCaseDecision(workingCase.parentCase.decision) &&
            decision !== CaseDecision.ACCEPTING_ALTERNATIVE_TRAVEL_BAN,
          caseType:
            decision === CaseDecision.ACCEPTING_ALTERNATIVE_TRAVEL_BAN
              ? CaseType.TRAVEL_BAN
              : workingCase.type,
          validToDate: `${formatDate(validToDate, 'PPPPp')
            ?.replace('dagur,', 'dagsins')
            ?.replace(' kl.', ', kl.')}`,
          hasIsolation: isAcceptingCaseDecision(decision) && isCustodyIsolation,
          isolationEndsBeforeValidToDate,
          isolationToDate: formatDate(isolationToDate, 'PPPPp')
            ?.replace('dagur,', 'dagsins')
            ?.replace(' kl.', ', kl.'),
        },
      )
}
