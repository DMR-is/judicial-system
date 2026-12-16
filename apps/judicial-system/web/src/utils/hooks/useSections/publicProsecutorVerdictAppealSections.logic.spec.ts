import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealCaseState } from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getPublicProsecutorVerdictAppealSections,
  getPublicProsecutorVerdictAppealStage,
} from './publicProsecutorVerdictAppealSections.logic'

const appeal = (fields: Partial<AppealCase>) =>
  ({
    id: 'verdict-appeal',
    appealState: AppealCaseState.APPEALED,
    ...fields,
  } as AppealCase)

describe('getPublicProsecutorVerdictAppealStage', () => {
  it('is the appeal while it is being registered', () => {
    expect(getPublicProsecutorVerdictAppealStage(undefined)).toBe('appeal')
    expect(getPublicProsecutorVerdictAppealStage(null)).toBe('appeal')
  })

  it('is the appeal while no summons has been sent to the court', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({
          appealSummonses: [
            { id: 'summons', sentToCourtOfAppealsDate: null },
          ] as AppealCase['appealSummonses'],
        }),
      ),
    ).toBe('appeal')
  })

  it('is the court of appeals once a summons has been sent there', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({
          appealSummonses: [
            { id: 'draft', sentToCourtOfAppealsDate: null },
            { id: 'sent', sentToCourtOfAppealsDate: '2026-12-01T10:00:00Z' },
          ] as AppealCase['appealSummonses'],
        }),
      ),
    ).toBe('courtOfAppeals')
  })

  it('is the court of appeals once the court has numbered the appeal', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({ appealCaseNumber: '555/2026' }),
      ),
    ).toBe('courtOfAppeals')
  })

  it('is the court of appeals while the court is ready to complete it', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({ appealState: AppealCaseState.READY_TO_COMPLETE }),
      ),
    ).toBe('courtOfAppeals')
  })

  it('is the appeal again once a numbered appeal is withdrawn', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({
          appealState: AppealCaseState.WITHDRAWN,
          appealCaseNumber: '555/2026',
        }),
      ),
    ).toBe('appeal')
  })

  it('is the outcome once the court has completed it', () => {
    expect(
      getPublicProsecutorVerdictAppealStage(
        appeal({
          appealState: AppealCaseState.COMPLETED,
          appealCaseNumber: '555/2026',
        }),
      ),
    ).toBe('outcome')
  })
})

describe('getPublicProsecutorVerdictAppealSections', () => {
  const activeNames = (sections: { name: string; isActive: boolean }[]) =>
    sections.filter((s) => s.isActive).map((s) => s.name)

  it('names the three steps after the district court result, in order', () => {
    expect(
      getPublicProsecutorVerdictAppealSections(appeal({})).map((s) => s.name),
    ).toEqual(['Áfrýjun', 'Málsmeðferð Landsréttar', 'Niðurstaða'])
  })

  it.each([
    ['Áfrýjun', appeal({})],
    ['Málsmeðferð Landsréttar', appeal({ appealCaseNumber: '555/2026' })],
    ['Niðurstaða', appeal({ appealState: AppealCaseState.COMPLETED })],
  ])('marks %s and no other step active', (expected, verdictAppealCase) => {
    expect(
      activeNames(getPublicProsecutorVerdictAppealSections(verdictAppealCase)),
    ).toEqual([expected])
  })
})
