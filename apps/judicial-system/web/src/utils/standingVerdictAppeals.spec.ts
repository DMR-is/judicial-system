import { AppealSummonsAppellantSide } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  AppealEventType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getEarliestStandingAppealDate,
  getStandingAppealSummonsDefendants,
} from './standingVerdictAppeals'

describe('getStandingAppealSummonsDefendants', () => {
  const theCase = (
    appealEventLogs: NonNullable<
      NonNullable<WorkingCase['verdictAppealCase']>['appealEventLogs']
    >,
    defendants: WorkingCase['defendants'] = [
      {
        id: 'defendant_a',
        name: 'Jón',
        nationalId: '0101303019',
        address: 'Laugavegur 1',
        verdict: { id: 'v1', appealDate: '2026-06-04T00:00:00.000Z' },
      },
      {
        id: 'defendant_b',
        name: 'Guðrún',
        nationalId: '0101302989',
        address: 'Laugavegur 2',
      },
    ],
  ): Pick<WorkingCase, 'defendants' | 'verdictAppealCase'> => ({
    defendants,
    verdictAppealCase: {
      id: 'appeal_id',
      appealEventLogs,
    },
  })

  it('returns a defence row for a standing defence appeal', () => {
    expect(
      getStandingAppealSummonsDefendants(
        theCase([
          {
            id: 'e1',
            created: '2026-06-05T10:00:00.000Z',
            eventType: AppealEventType.APPEALED,
            defendantId: 'defendant_a',
            userRole: UserRole.DEFENDER,
          },
        ]),
      ),
    ).toEqual([
      {
        defendantId: 'defendant_a',
        name: 'Jón',
        nationalId: '0101303019',
        address: 'Laugavegur 1',
        appellantSide: AppealSummonsAppellantSide.DEFENCE,
        appealDate: '2026-06-04T00:00:00.000Z',
      },
    ])
  })

  // The verdict carries the filing date of a defence appeal only once someone
  // has typed it in; until then the moment the appeal was registered stands in.
  it('dates a defence appeal by its event when the verdict has no date', () => {
    const [row] = getStandingAppealSummonsDefendants(
      theCase([
        {
          id: 'e1',
          created: '2026-06-05T10:00:00.000Z',
          eventType: AppealEventType.APPEALED,
          defendantId: 'defendant_b',
          userRole: UserRole.DEFENDER,
        },
      ]),
    )

    expect(row.appellantSide).toBe(AppealSummonsAppellantSide.DEFENCE)
    expect(row.appealDate).toBe('2026-06-05T10:00:00.000Z')
  })

  it('uses prosecution wording when both sides stand', () => {
    const [row] = getStandingAppealSummonsDefendants(
      theCase([
        {
          id: 'e1',
          created: '2026-06-04T10:00:00.000Z',
          eventType: AppealEventType.APPEALED,
          defendantId: 'defendant_a',
          userRole: UserRole.DEFENDER,
        },
        {
          id: 'e2',
          created: '2026-06-05T10:00:00.000Z',
          eventType: AppealEventType.APPEALED,
          defendantId: 'defendant_a',
          userRole: UserRole.PROSECUTOR,
        },
      ]),
    )

    expect(row.appellantSide).toBe(AppealSummonsAppellantSide.PROSECUTION)
    expect(row.appealDate).toBe('2026-06-05T10:00:00.000Z')
  })

  it('drops a withdrawn appeal', () => {
    expect(
      getStandingAppealSummonsDefendants(
        theCase([
          {
            id: 'e1',
            created: '2026-06-04T10:00:00.000Z',
            eventType: AppealEventType.APPEALED,
            defendantId: 'defendant_a',
            userRole: UserRole.DEFENDER,
          },
          {
            id: 'e2',
            created: '2026-06-05T10:00:00.000Z',
            eventType: AppealEventType.APPEAL_WITHDRAWN,
            defendantId: 'defendant_a',
            userRole: UserRole.DEFENDER,
          },
        ]),
      ),
    ).toEqual([])
  })

  it('keeps defendant order from the case', () => {
    expect(
      getStandingAppealSummonsDefendants(
        theCase([
          {
            id: 'e2',
            created: '2026-06-05T10:00:00.000Z',
            eventType: AppealEventType.APPEALED,
            defendantId: 'defendant_b',
            userRole: UserRole.PROSECUTOR,
          },
          {
            id: 'e1',
            created: '2026-06-04T10:00:00.000Z',
            eventType: AppealEventType.APPEALED,
            defendantId: 'defendant_a',
            userRole: UserRole.DEFENDER,
          },
        ]),
      ).map((row) => row.defendantId),
    ).toEqual(['defendant_a', 'defendant_b'])
  })
})

describe('getEarliestStandingAppealDate', () => {
  it('returns the earliest date', () => {
    expect(
      getEarliestStandingAppealDate([
        { appealDate: '2026-06-05T00:00:00.000Z' },
        { appealDate: '2026-06-04T00:00:00.000Z' },
      ]),
    ).toBe('2026-06-04T00:00:00.000Z')
  })
})
