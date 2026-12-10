import type { WorkingCase } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import type { AppealEventLog } from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealEventType } from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getVerdictAppealOverviewHeaderLines,
  getVerdictAppealReceivedDate,
} from './VerdictAppealOverview.logic'

type HeaderCase = Pick<
  WorkingCase,
  'courtCaseNumber' | 'rulingDate' | 'verdictAppealCase'
>

const appealedAt = (created: string): AppealEventLog =>
  ({ eventType: AppealEventType.APPEALED, created } as AppealEventLog)

describe('getVerdictAppealReceivedDate', () => {
  it('finds nothing when there is no appeal yet', () => {
    expect(
      getVerdictAppealReceivedDate({ verdictAppealCase: null } as HeaderCase),
    ).toBeUndefined()
  })

  it('takes the date the court received the appeal', () => {
    expect(
      getVerdictAppealReceivedDate({
        verdictAppealCase: {
          appealReceivedByCourtDate: '2026-09-09T10:05:24.576Z',
          appealEventLogs: [appealedAt('2026-09-01T08:00:00.000Z')],
        },
      } as HeaderCase),
    ).toBe('2026-09-09T10:05:24.576Z')
  })

  // An appeal is received when the court registers its case number. Until
  // then the appeals filed say nothing about when it arrived.
  it('finds nothing before the court has received the appeal, appeals filed or not', () => {
    expect(
      getVerdictAppealReceivedDate({
        verdictAppealCase: {
          appealReceivedByCourtDate: null,
          appealEventLogs: [appealedAt('2026-09-09T10:05:24.576Z')],
        },
      } as HeaderCase),
    ).toBeUndefined()
  })
})

describe('getVerdictAppealOverviewHeaderLines', () => {
  it('names the district case, the ruling and the arrival of the appeal', () => {
    expect(
      getVerdictAppealOverviewHeaderLines({
        courtCaseNumber: 'S-14/2026',
        rulingDate: '2026-03-10T17:25:24.000Z',
        verdictAppealCase: {
          appealReceivedByCourtDate: '2026-09-09T10:05:24.576Z',
        },
      } as HeaderCase),
    ).toEqual([
      'Héraðsdómsmál S-14/2026',
      'Dómsuppkvaðning 10. mars 2026',
      'Áfrýjun barst Landsrétti 9. september 2026',
    ])
  })

  it('leaves out the received line until the court has received the appeal', () => {
    expect(
      getVerdictAppealOverviewHeaderLines({
        courtCaseNumber: 'S-14/2026',
        rulingDate: '2026-03-10T17:25:24.000Z',
        verdictAppealCase: {
          appealEventLogs: [appealedAt('2026-09-09T10:05:24.576Z')],
        },
      } as HeaderCase),
    ).toEqual(['Héraðsdómsmál S-14/2026', 'Dómsuppkvaðning 10. mars 2026'])
  })

  // The page opens on an appeal that has barely begun as readily as on a
  // finished one, so a line with nothing behind it is left out rather than
  // rendered with a blank date.
  it('leaves out what is not known', () => {
    expect(
      getVerdictAppealOverviewHeaderLines({
        courtCaseNumber: 'S-14/2026',
        rulingDate: null,
        verdictAppealCase: null,
      } as HeaderCase),
    ).toEqual(['Héraðsdómsmál S-14/2026'])
  })
})
