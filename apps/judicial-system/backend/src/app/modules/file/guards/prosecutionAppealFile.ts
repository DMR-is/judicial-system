import {
  type CaseFileCategory,
  isProsecutionUser,
  isProsecutionUserAtOffice,
  prosecutionAppealFileCategories,
  type User,
} from '@judicial/judicial-system/types'

import { Case } from '../../repository'

// The prosecution's files on a ruling appeal are filed and removed by the
// office that prosecutes the case. A prosecutor at the public prosecutor's
// office can write a case of another office - as its reviewer, or to argue its
// verdict appeal - which CaseWriteGuard allows, and that must not make its
// ruling appeal files theirs. The verdict appeal has categories of its own,
// so it is not affected.
export const isProsecutionAppealFileOfAnotherOffice = (
  user: User | undefined,
  theCase: Case,
  category?: CaseFileCategory | null,
): boolean =>
  Boolean(category) &&
  prosecutionAppealFileCategories.includes(category as CaseFileCategory) &&
  isProsecutionUser(user) &&
  !isProsecutionUserAtOffice(user, theCase.prosecutorsOfficeId)
