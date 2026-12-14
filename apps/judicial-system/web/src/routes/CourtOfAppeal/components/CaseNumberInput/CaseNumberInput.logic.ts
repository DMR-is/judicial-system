import type { WorkingCase } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { applyAppealCaseUpdate } from '@judicial/judicial-system-web/src/utils/utils'

/**
 * The working case once the appeal case number has been saved. Registering
 * the first number of a verdict appeal receives it, so the server's state and
 * received date are taken from the saved appeal. The number itself is left as
 * the user has it: they may have typed on while the request was out.
 */
export const withSavedAppealCaseNumber = (
  workingCase: WorkingCase,
  appealCaseId: string,
  savedAppealCase:
    | Pick<AppealCase, 'appealState' | 'appealReceivedByCourtDate'>
    | null
    | undefined,
): WorkingCase =>
  savedAppealCase
    ? applyAppealCaseUpdate(workingCase, appealCaseId, {
        appealState: savedAppealCase.appealState,
        appealReceivedByCourtDate: savedAppealCase.appealReceivedByCourtDate,
      })
    : workingCase
