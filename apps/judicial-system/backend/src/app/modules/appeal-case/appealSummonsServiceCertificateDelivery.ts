import { MessageType } from '@judicial/judicial-system/message'
import {
  isAppealSummonsServiceCertificateDue,
  type User,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../middleware'
import {
  AppealCase,
  AppealSummons,
  AppealSummonsServiceRecipient,
} from '../repository'

// Each service certificate of an appeal summons reaches the court of appeals
// robot as an email of its own, once it is due. The police are not a user of
// the system, so a delivery queued by their update carries no user.
export const queueAppealSummonsServiceCertificateDeliveries = (
  caseId: string,
  appealCase: Pick<AppealCase, 'id' | 'appealCaseNumber'>,
  summons: Pick<AppealSummons, 'id' | 'sentToCourtOfAppealsDate'>,
  services: AppealSummonsServiceRecipient[],
  user?: User,
): void => {
  for (const service of services) {
    if (isAppealSummonsServiceCertificateDue(appealCase, summons, service)) {
      queueMessagesAfterCommit({
        type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_APPEAL_SUMMONS_SERVICE_CERTIFICATE,
        user,
        caseId,
        elementId: [appealCase.id, summons.id, service.id],
      })
    }
  }
}
