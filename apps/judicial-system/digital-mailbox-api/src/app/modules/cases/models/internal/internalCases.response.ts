import { CaseState, VerdictAppealEvent } from '@judicial/judicial-system/types'

import { VerdictAppealCase } from './internalCase.response'

export class InternalCasesResponse {
  id!: string
  courtCaseNumber!: string
  type!: string
  state!: CaseState
  // Only the defendants matching the requesting national id
  defendants?: { id?: string }[]
  verdictAppealCase?: Pick<VerdictAppealCase, 'id' | 'appealState'> & {
    // Only the appeal and withdrawal events
    appealEventLogs?: VerdictAppealEvent[]
    appealSummonses?: {
      id: string
      services?: {
        id: string
        defendantId?: string
        externalPoliceDocumentId?: string
        sentToServiceDate: Date
      }[]
    }[]
  }
}
