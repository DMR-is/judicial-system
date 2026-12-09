import type { IntlShape } from 'react-intl'

import { TIME_FORMAT } from '@judicial/judicial-system/consts'
import {
  capitalize,
  formatDate,
  lowercase,
} from '@judicial/judicial-system/formatters'
import { signedVerdictOverview as m } from '@judicial/judicial-system-web/messages'

export const createCaseModifiedExplanation = (
  formatMessage: IntlShape['formatMessage'],
  previousExplanation: string | null | undefined,
  nextExplanation: string,
  userName?: string | null,
  userTitle?: string | null,
  institutionName?: string | null,
): string => {
  const now = new Date()
  const history = previousExplanation ? `${previousExplanation}\n\n` : ''

  return `${history}${formatMessage(
    {
      id: m.sections.modifyDatesInfo.explanation,
      defaultMessage: m.sections.modifyDatesInfo.explanation,
    },
    {
      date: capitalize(formatDate(now, 'PPPP', true) || ''),
      time: formatDate(now, TIME_FORMAT),
      userName: userName ?? '',
      userTitle: lowercase(userTitle),
      institutionName: institutionName ?? '',
      explanation: nextExplanation,
    },
  )}`
}
