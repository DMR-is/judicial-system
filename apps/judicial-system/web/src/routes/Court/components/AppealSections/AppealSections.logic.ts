import type { IntlShape } from 'react-intl'

import type { CaseType } from '@judicial/judicial-system-web/src/graphql/schema'
import { SessionArrangements } from '@judicial/judicial-system-web/src/graphql/schema'

import { appealSections as m } from './AppealSections.strings'

/**
 * The announcement filled in for a defendant that appeals in court. It is a
 * whole sentence naming the defendant, because the end-of-session bookings
 * show it as that defendant's line, with no decision text in front of it.
 */
export const getDefendantAppealAnnouncement = (
  formatMessage: IntlShape['formatMessage'],
  theCase: {
    type?: CaseType | null
    sessionArrangements?: SessionArrangements | null
  },
  defendantName?: string | null,
): string =>
  theCase.sessionArrangements === SessionArrangements.ALL_PRESENT_SPOKESPERSON
    ? m.defendantAnnouncementAutofillSpokespersonAppealV2
    : formatMessage(
        {
          id: m.defendantAnnouncementAutofillAppealV2,
          defaultMessage: m.defendantAnnouncementAutofillAppealV2,
        },
        { caseType: theCase.type, name: defendantName?.trim() || 'NONE' },
      )
