import { Transaction } from 'sequelize'

import type { Logger } from '@judicial/logging'

import {
  captureSql,
  initCaseTableModels,
} from '../../case-table/caseTable.sqlProbe'
import { AppealVerdict } from '../models/appealVerdict.model'
import { AppealVerdictRepositoryService } from '../services/appealVerdictRepository.service'

describe('AppealVerdictRepositoryService - clearOfficeRecordsForCase', () => {
  beforeAll(initCaseTableModels)

  // A verdict can carry either record without the other, so both columns have
  // to be cleared and either one has to be enough to reach the row.
  it('clears the acquittal and the supreme court appeal on verdicts that carry either', async () => {
    const service = new AppealVerdictRepositoryService(
      AppealVerdict,
      {} as Logger,
    )

    // An update is captured as its statement and the values bound to it.
    const captured = await captureSql(() =>
      service.clearOfficeRecordsForCase('case_id', {
        transaction: {} as Transaction,
      }),
    )

    const { query, bind } = JSON.parse(captured)

    expect(query).toContain(
      'SET "is_acquitted_by_public_prosecution_office"=$1,"appeal_date"=$2,',
    )
    expect(bind.slice(0, 2)).toEqual([null, null])
    expect(query).toContain(
      'WHERE ("is_acquitted_by_public_prosecution_office" IS NOT NULL OR "appeal_date" IS NOT NULL) AND "case_id" = $4',
    )
    expect(bind[3]).toBe('case_id')
  })
})
