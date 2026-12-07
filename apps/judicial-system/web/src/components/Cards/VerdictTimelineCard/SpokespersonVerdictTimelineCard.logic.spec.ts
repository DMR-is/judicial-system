import {
  AppealCaseState,
  AppealEventType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getSpokespersonVerdictTimelineItems,
  withCivilClaimantName,
} from './SpokespersonVerdictTimelineCard.logic'

describe('getSpokespersonVerdictTimelineItems', () => {
  const claimant = { id: 'claimant_id', name: 'Krafa Eitt' }
  const otherClaimant = { id: 'other_claimant_id', name: 'Krafa Tvö' }

  const prosecutionAppeal = {
    id: 'prosecution_appeal',
    defendantId: 'defendant_id',
    eventType: AppealEventType.APPEALED,
    userRole: UserRole.PROSECUTOR,
    created: '2026-06-05T12:00:00.000Z',
  }

  const claimantDeadline = {
    id: 'claimant_deadline',
    civilClaimantId: 'claimant_id',
    deadline: '2026-09-14T00:00:00.000Z',
    isExpired: false,
  }

  it('says the defendant appealed', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        appealDate: '2026-06-04T00:00:00.000Z',
        verdictAppealCase: { appealState: AppealCaseState.RECEIVED },
        civilClaimants: [claimant],
      }),
    ).toEqual([{ text: 'Dómfelldi áfrýjaði 04.06.2026', tone: 'critical' }])
  })

  it('says the prosecution appealed', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          appealEventLogs: [prosecutionAppeal],
        },
        civilClaimants: [claimant],
      }),
    ).toEqual([{ text: 'Ákæruvaldið áfrýjaði 05.06.2026' }])
  })

  it('adds the claimant’s statement deadline after who appealed', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        appealDate: '2026-06-04T00:00:00.000Z',
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          appealEventLogs: [prosecutionAppeal],
          statementDeadlines: [claimantDeadline],
        },
        civilClaimants: [claimant],
      }).map((item) => item.text),
    ).toEqual([
      'Dómfelldi áfrýjaði 04.06.2026',
      'Ákæruvaldið áfrýjaði 05.06.2026',
      'Frestur til að skila greinargerð er til 14.09.2026',
    ])
  })

  it('says the deadline ran out once it has expired', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [{ ...claimantDeadline, isExpired: true }],
        },
        civilClaimants: [claimant],
      }).map((item) => item.text),
    ).toEqual(['Frestur til að skila greinargerð rann út 14.09.2026'])
  })

  it('replaces the deadline with the sent date once the claimant has filed', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [claimantDeadline],
          appealEventLogs: [
            {
              id: 'statement_sent',
              civilClaimantId: 'claimant_id',
              eventType: AppealEventType.APPEAL_STATEMENT_SENT,
              userRole: UserRole.DEFENDER,
              created: '2026-09-10T12:00:00.000Z',
            },
          ],
        },
        civilClaimants: [claimant],
      }).map((item) => item.text),
    ).toEqual(['Greinargerð send 10.09.2026'])
  })

  it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
    'leaves the statement line off once the appeal is %s',
    (appealState) => {
      expect(
        getSpokespersonVerdictTimelineItems({
          defendantId: 'defendant_id',
          appealDate: '2026-06-04T00:00:00.000Z',
          verdictAppealCase: {
            appealState,
            statementDeadlines: [claimantDeadline],
          },
          civilClaimants: [claimant],
        }).map((item) => item.text),
      ).toEqual(['Dómfelldi áfrýjaði 04.06.2026'])
    },
  )

  it('names each claimant when the spokesperson represents more than one', () => {
    expect(
      getSpokespersonVerdictTimelineItems({
        defendantId: 'defendant_id',
        verdictAppealCase: {
          appealState: AppealCaseState.RECEIVED,
          statementDeadlines: [
            claimantDeadline,
            {
              id: 'other_deadline',
              civilClaimantId: 'other_claimant_id',
              deadline: '2026-09-20T00:00:00.000Z',
              isExpired: false,
            },
          ],
        },
        civilClaimants: [claimant, otherClaimant],
      }).map((item) => item.text),
    ).toEqual([
      'Frestur til að skila greinargerð er til 14.09.2026 – Krafa Eitt',
      'Frestur til að skila greinargerð er til 20.09.2026 – Krafa Tvö',
    ])
  })
})

describe('withCivilClaimantName', () => {
  it('leaves the text as it is when the claimant need not be named', () => {
    expect(
      withCivilClaimantName('Senda greinargerð', { name: 'A' }, false),
    ).toBe('Senda greinargerð')
  })

  it('labels a claimant without a name when asked to name them', () => {
    expect(
      withCivilClaimantName('Senda greinargerð', { name: null }, true),
    ).toBe('Senda greinargerð – Kröfuhafi')
  })

  it('names the claimant when asked to', () => {
    expect(
      withCivilClaimantName('Senda greinargerð', { name: 'A' }, true),
    ).toBe('Senda greinargerð – A')
  })
})
