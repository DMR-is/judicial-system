import { MessageType } from '@judicial/judicial-system/message'
import type {
  AppealStatementParty,
  User,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../middleware'
import { AppealCase, Case } from '../repository'
import { getVerdictAppealStatementFilesOfParty } from './appealCase.helpers'

// A party's statement in a verdict appeal reaches the court of appeals robot
// when it is filed, whether by the party itself or by the court on its behalf,
// provided the court has registered its case number. Before that, registering
// the number sends it with the rest. Each file goes as an email of its own.
export const queueVerdictAppealStatementDelivery = (
  theCase: Case,
  appealCase: AppealCase,
  party: AppealStatementParty,
  user: User,
): void => {
  if (!appealCase.appealCaseNumber) {
    return
  }

  for (const caseFile of getVerdictAppealStatementFilesOfParty(
    theCase,
    party,
  )) {
    queueMessagesAfterCommit({
      type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
      user,
      caseId: theCase.id,
      elementId: [appealCase.id, caseFile.id],
    })
  }
}
