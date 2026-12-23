import { Includeable, IncludeOptions, WhereOptions } from 'sequelize'

import {
  CaseFileCategory,
  verdictAppealAdditionalFileCategories,
} from '@judicial/judicial-system/types'

import {
  captureSql,
  initCaseTableModels,
} from '../../case-table/caseTable.sqlProbe'
import { AppealSummons } from '../models/appealSummons.model'
import { Case } from '../models/case.model'
import { CaseFile } from '../models/caseFile.model'
import {
  caseInclude,
  getLimitedAccessCaseInclude,
} from '../types/caseRepository.types'

// The ruling order appeals are loaded by a query of their own, so nothing in
// the case query may be joined under their alias. An include object shared
// between the appeal case includes breaks this: the assistant's institution is
// joined against whichever appeal case include claimed the object last, which
// is the one that is not in the query.
describe('case includes - appeal assistant joins', () => {
  beforeAll(() => {
    initCaseTableModels()
  })

  it.each([
    ['case include', () => caseInclude],
    ['limited access case include', () => getLimitedAccessCaseInclude()],
  ])(
    'joins the institution of each appeal assistant under its own appeal case in the %s',
    async (_, getInclude) => {
      const sql = await captureSql(() =>
        Case.findOne({ where: { id: 'case-id' }, include: getInclude() }),
      )

      expect(sql).toContain(
        'AS "appealCase->appealAssistant->institution" ON "appealCase->appealAssistant"."institution_id"',
      )
      expect(sql).toContain(
        'AS "verdictAppealCase->appealAssistant->institution" ON "verdictAppealCase->appealAssistant"."institution_id"',
      )
      expect(sql).not.toContain('"rulingOrderAppealCases->')
    },
  )
})

// The files the district court sends the public prosecution office in a
// verdict appeal reach nobody with limited access. Each case file list in the
// limited access include is loaded by a query of its own, so the SQL is built
// from each list's where options rather than from the case query.
describe('limited access case include - verdict appeal case files', () => {
  const findCaseFileWheres = (includes: Includeable[]): WhereOptions[] =>
    includes.flatMap((include) => {
      const options = include as IncludeOptions
      const own =
        options.as === 'caseFiles' && options.where ? [options.where] : []

      return [...own, ...findCaseFileWheres(options.include ?? [])]
    })

  beforeAll(() => {
    initCaseTableModels()
  })

  it('names the category in none of the case file lists', async () => {
    const wheres = findCaseFileWheres(getLimitedAccessCaseInclude())
    const sqls: string[] = []

    // One at a time: each capture swaps the connection's query method.
    for (const where of wheres) {
      sqls.push(await captureSql(() => CaseFile.findAll({ where })))
    }

    expect(sqls).toHaveLength(3)

    for (const sql of sqls) {
      expect(sql).toContain('"category" IN (')
      expect(sql).not.toContain(
        CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
      )
    }
  })

  // An advocate who is only on the appeal reads the case through this include,
  // so a category it leaves out is absent from the case however the guards
  // rule. The additional files belong to the appeal of this case alone, so the
  // lists of the merged and split cases do not name them.
  it.each(verdictAppealAdditionalFileCategories)(
    "names %s in the case's own case file list only",
    async (category) => {
      const wheres = findCaseFileWheres(getLimitedAccessCaseInclude())
      const sqls: string[] = []

      for (const where of wheres) {
        sqls.push(await captureSql(() => CaseFile.findAll({ where })))
      }

      expect(sqls.map((sql) => sql.includes(`'${category}'`))).toEqual([
        true,
        false,
        false,
      ])
    },
  )
})

// The public prosecution office may send files in a verdict appeal once an
// appeal summons has been sent to the court of appeals. The upload and the
// notification read that off the summonses the case include loads, in a query
// of their own, so that query has to select the date.
describe('case include - verdict appeal summonses', () => {
  beforeAll(() => {
    initCaseTableModels()
  })

  it('selects the date each summons was sent to the court of appeals', async () => {
    const verdictAppealCase = caseInclude.find(
      (include) => (include as IncludeOptions).as === 'verdictAppealCase',
    ) as IncludeOptions | undefined
    const appealSummonses = verdictAppealCase?.include?.find(
      (include) => (include as IncludeOptions).as === 'appealSummonses',
    ) as IncludeOptions | undefined

    expect(appealSummonses).toBeDefined()

    const sql = await captureSql(() =>
      AppealSummons.findAll({
        attributes: appealSummonses?.attributes,
        where: { appealCaseId: 'appeal-case-id' },
      }),
    )

    expect(sql).toContain('"sent_to_court_of_appeals_date"')
  })
})
