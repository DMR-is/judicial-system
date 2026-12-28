import { Transaction } from 'sequelize'

import type { Logger } from '@judicial/logging'

import { User, UserRole } from '@judicial/judicial-system/types'

import {
  captureSql,
  initCaseTableModels,
} from '../../case-table/caseTable.sqlProbe'
import { DefendantEventLog } from '../models/defendantEventLog.model'
import { DefendantEventLogRepositoryService } from '../services/defendantEventLogRepository.service'

describe('DefendantEventLogRepositoryService - recordOpenedByDefender', () => {
  beforeAll(() => {
    initCaseTableModels()
  })

  // Without the conflict clause, two simultaneous reads of a case by the same
  // defender would fail one of them on the unique index.
  it('inserts an opening per defendant and skips those already on record', async () => {
    const service = new DefendantEventLogRepositoryService(DefendantEventLog, {
      debug: jest.fn(),
      error: jest.fn(),
    } as unknown as Logger)

    const sql = await captureSql(() =>
      service.recordOpenedByDefender(
        'case-id',
        ['first-defendant-id', 'second-defendant-id'],
        { nationalId: '0000000001', role: UserRole.DEFENDER } as User,
        { transaction: {} as Transaction },
      ),
    )

    expect(sql).toMatch(/^INSERT INTO "defendant_event_log"/)
    expect(sql).toContain("'first-defendant-id'")
    expect(sql).toContain("'second-defendant-id'")
    expect(sql).toContain('ON CONFLICT DO NOTHING')
  })
})
