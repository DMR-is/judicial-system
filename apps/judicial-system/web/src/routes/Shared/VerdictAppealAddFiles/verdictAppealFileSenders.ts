import {
  DISTRICT_COURT_INDICTMENT_CASE_COMPLETED_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  canSendVerdictAppealCaseFiles,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { User } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  CaseFileCategory,
  TrackedNotificationType,
} from '@judicial/judicial-system-web/src/graphql/schema'

export type VerdictAppealFileSender =
  | 'publicProsecutionOffice'
  | 'districtCourt'

interface VerdictAppealFileSending {
  // The route the page leads back to, without the case id.
  overviewRoute: string
  // Whether the user may send files in this appeal, by the sender's own rule.
  maySend: (
    user: User | undefined,
    verdictAppealCase: WorkingCase['verdictAppealCase'],
  ) => boolean
  caseFileCategory: CaseFileCategory
  notificationType: TrackedNotificationType
  uploadInputName: string
  // The confirmation's text, naming who is told about the files.
  modalText: string
}

// What each sender's files are, when they may be sent and who hears of them.
// The rule, the category and the notification belong together: the backend
// accepts each only from its own sender, so they are chosen here as one and
// never passed separately.
export const verdictAppealFileSendings: Record<
  VerdictAppealFileSender,
  VerdictAppealFileSending
> = {
  publicProsecutionOffice: {
    overviewRoute: PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_OVERVIEW_ROUTE,
    maySend: canSendVerdictAppealCaseFiles,
    caseFileCategory: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    notificationType: TrackedNotificationType.VERDICT_APPEAL_FILES_SENT,
    uploadInputName: 'verdictAppealProsecutionCaseFiles',
    modalText:
      'Landsréttur og málflytjendur fá tilkynningu um ný gögn í málinu.',
  },
  districtCourt: {
    overviewRoute: DISTRICT_COURT_INDICTMENT_CASE_COMPLETED_ROUTE,
    maySend: canSendDistrictCourtVerdictAppealCaseFiles,
    caseFileCategory: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
    notificationType:
      TrackedNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
    uploadInputName: 'verdictAppealDistrictCourtCaseFiles',
    modalText: 'Ríkissaksóknari fær tilkynningu um ný gögn í málinu.',
  },
}
