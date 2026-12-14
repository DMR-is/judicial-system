import { MessageType } from '@judicial/judicial-system/message'
import {
  CaseFileCategory,
  CaseFileState,
  type User,
} from '@judicial/judicial-system/types'

import { queueMessagesAfterCommit } from '../../../middleware'
import { AppealCase, Case, CaseFile } from '../../repository'
import { queueVerdictAppealStatementDelivery } from '../verdictAppealStatementDelivery'

jest.mock('../../../middleware/queueMessagesAfterCommit')

describe('queueVerdictAppealStatementDelivery', () => {
  const user = { id: 'user' } as User
  const stored = (id: string, fields: Partial<CaseFile>): CaseFile =>
    ({
      id,
      state: CaseFileState.STORED_IN_RVG,
      isKeyAccessible: true,
      ...fields,
    } as CaseFile)

  const defendantStatement = stored('defendant-statement', {
    category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    defendantId: 'a',
  })
  const defendantStatementCaseFile = stored('defendant-statement-case-file', {
    category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
    defendantId: 'a',
  })
  const otherDefendantStatement = stored('other-defendant-statement', {
    category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
    defendantId: 'b',
  })
  const prosecutionStatement = stored('prosecution-statement', {
    category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
  })
  const theCase = {
    id: 'case',
    caseFiles: [
      defendantStatement,
      otherDefendantStatement,
      prosecutionStatement,
      defendantStatementCaseFile,
    ],
  } as Case

  const delivery = (caseFile: CaseFile) => ({
    type: MessageType.DELIVERY_TO_COURT_OF_APPEALS_CASE_FILE,
    user,
    caseId: theCase.id,
    elementId: ['appeal-case', caseFile.id],
  })

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('queues each statement file of the party once it has a case number', () => {
    queueVerdictAppealStatementDelivery(
      theCase,
      { id: 'appeal-case', appealCaseNumber: '100/2026' } as AppealCase,
      { defendantId: 'a' },
      user,
    )

    expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
      [delivery(defendantStatement)],
      [delivery(defendantStatementCaseFile)],
    ])
  })

  it("queues the prosecution's statement for the party naming no one", () => {
    queueVerdictAppealStatementDelivery(
      theCase,
      { id: 'appeal-case', appealCaseNumber: '100/2026' } as AppealCase,
      {},
      user,
    )

    expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
      [delivery(prosecutionStatement)],
    ])
  })

  it('does not queue a statement file whose document is not accessible', () => {
    queueVerdictAppealStatementDelivery(
      {
        id: 'case',
        caseFiles: [
          { ...defendantStatement, isKeyAccessible: false } as CaseFile,
          defendantStatementCaseFile,
        ],
      } as Case,
      { id: 'appeal-case', appealCaseNumber: '100/2026' } as AppealCase,
      { defendantId: 'a' },
      user,
    )

    expect((queueMessagesAfterCommit as jest.Mock).mock.calls).toEqual([
      [delivery(defendantStatementCaseFile)],
    ])
  })

  it('queues nothing before the appeal has a case number', () => {
    queueVerdictAppealStatementDelivery(
      theCase,
      { id: 'appeal-case' } as AppealCase,
      { defendantId: 'a' },
      user,
    )

    expect(queueMessagesAfterCommit).not.toHaveBeenCalled()
  })
})
