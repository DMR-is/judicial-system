import {
  AppealCaseState,
  AppealEventType,
} from '@island.is/judicial-system-web/src/graphql/schema'

import {
  getAppealStatementStatusItem,
  getOpenAppealStatementDeadlineItem,
} from './appealStatementDeadlineItem.logic'

describe('getOpenAppealStatementDeadlineItem', () => {
  const openCase = {
    appealState: AppealCaseState.RECEIVED,
    statementDeadlines: [
      {
        id: 'prosecution_deadline',
        deadline: '2026-09-14T00:00:00.000Z',
        isExpired: false,
      },
      {
        id: 'defendant_deadline',
        defendantId: 'defendant_id',
        deadline: '2026-09-20T00:00:00.000Z',
        isExpired: false,
      },
    ],
  }

  it('returns the prosecution deadline when no party is named', () => {
    expect(getOpenAppealStatementDeadlineItem(openCase, {})).toEqual({
      text: 'Frestur til að skila greinargerð er til 14.09.2026',
    })
  })

  it('returns the named defendant deadline', () => {
    expect(
      getOpenAppealStatementDeadlineItem(openCase, {
        defendantId: 'defendant_id',
      }),
    ).toEqual({
      text: 'Frestur til að skila greinargerð er til 20.09.2026',
    })
  })

  it('says the deadline has run out when isExpired is true', () => {
    expect(
      getOpenAppealStatementDeadlineItem(
        {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            {
              id: 'prosecution_deadline',
              deadline: '2026-09-14T00:00:00.000Z',
              isExpired: true,
            },
          ],
        },
        {},
      ),
    ).toEqual({
      text: 'Frestur til að skila greinargerð rann út 14.09.2026',
    })
  })

  it('is absent once the appeal is completed or withdrawn', () => {
    expect(
      getOpenAppealStatementDeadlineItem(
        { ...openCase, appealState: AppealCaseState.COMPLETED },
        {},
      ),
    ).toBeUndefined()
    expect(
      getOpenAppealStatementDeadlineItem(
        { ...openCase, appealState: AppealCaseState.WITHDRAWN },
        {},
      ),
    ).toBeUndefined()
  })

  it('is absent when the party has no deadline', () => {
    expect(
      getOpenAppealStatementDeadlineItem(openCase, {
        defendantId: 'other_defendant',
      }),
    ).toBeUndefined()
  })
})

describe('getAppealStatementStatusItem', () => {
  const party = { civilClaimantId: 'claimant_id' }
  const deadline = {
    id: 'claimant_deadline',
    civilClaimantId: 'claimant_id',
    deadline: '2026-09-14T00:00:00.000Z',
    isExpired: false,
  }
  const sent = {
    id: 'statement_sent',
    civilClaimantId: 'claimant_id',
    eventType: AppealEventType.APPEAL_STATEMENT_SENT,
    created: '2026-09-10T12:00:00.000Z',
  }

  it('returns the deadline while nothing has been filed', () => {
    expect(
      getAppealStatementStatusItem(
        {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [deadline],
        },
        party,
      ),
    ).toEqual({ text: 'Frestur til að skila greinargerð er til 14.09.2026' })
  })

  it('returns the sent date once the party has filed', () => {
    expect(
      getAppealStatementStatusItem(
        {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [deadline],
          appealEventLogs: [sent],
        },
        party,
      ),
    ).toEqual({ text: 'Greinargerð send 10.09.2026' })
  })

  it('returns the sent date even without a deadline', () => {
    expect(
      getAppealStatementStatusItem(
        { appealState: AppealCaseState.RECEIVED, appealEventLogs: [sent] },
        party,
      ),
    ).toEqual({ text: 'Greinargerð send 10.09.2026' })
  })

  it('ignores another party’s filing', () => {
    expect(
      getAppealStatementStatusItem(
        {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [deadline],
          appealEventLogs: [{ ...sent, civilClaimantId: 'other_claimant_id' }],
        },
        party,
      ),
    ).toEqual({ text: 'Frestur til að skila greinargerð er til 14.09.2026' })
  })

  it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
    'is absent once the appeal is %s',
    (appealState) => {
      expect(
        getAppealStatementStatusItem(
          {
            appealState,
            statementDeadlines: [deadline],
            appealEventLogs: [sent],
          },
          party,
        ),
      ).toBeUndefined()
    },
  )

  it('is absent without an appeal', () => {
    expect(getAppealStatementStatusItem(undefined, party)).toBeUndefined()
  })
})
