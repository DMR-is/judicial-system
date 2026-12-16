import type { User } from '@judicial/judicial-system/types'
import {
  AppealCaseState,
  AppealEventType,
  AppealRulingType,
  CaseIndictmentRulingDecision,
  caseTables,
  CaseTableType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system/types'

import * as repository from '../repository'
import { caseTableCellGenerators } from './caseTable.cellGenerators'
import { captureSql, initCaseTableModels } from './caseTable.sqlProbe'
import { toDisplayCases } from './caseTable.types'
import {
  getAllIncludes,
  getAttributes,
  getGlobalIncludes,
} from './caseTable.utils'
import {
  caseTableWhereOptions,
  userAccessWhereOptions,
} from './caseTable.whereOptions'

/**
 * The public prosecution office sends a defendant to the prison admin on the
 * district court verdict, once its reviewer has accepted it, or on the court
 * of appeals verdict, once the court has completed the verdict appeal. The
 * second carries no accepted review - the district court review of such a case
 * may have been to appeal, or never made - so the completed verdict appeal
 * stands in for it.
 *
 * Which defendants a list holds, and which cases the prison admin can reach at
 * all, is decided in SQL the where options only hint at, so that is asserted
 * on the SQL. What the rows show of the court of appeals is decided when the
 * rows are built, and is asserted on the rows.
 */
describe('prison admin indictment lists after a verdict appeal', () => {
  const prisonAdminUser = {
    id: 'prison_admin_user_id',
    role: UserRole.PRISON_SYSTEM_STAFF,
    institution: {
      id: 'prison_admin_id',
      type: InstitutionType.PRISON_ADMIN,
    },
  } as User

  const lists = [
    CaseTableType.PRISON_ADMIN_INDICTMENTS_SENT_TO_PRISON_ADMIN,
    CaseTableType.PRISON_ADMIN_INDICTMENTS_REGISTERED_RULING,
  ]

  beforeAll(initCaseTableModels)

  const flat = (sql: string) => sql.replace(/\s+/g, ' ')

  const membershipSql = async (tableType: CaseTableType) => {
    const whereOptions = caseTableWhereOptions[tableType](prisonAdminUser)
    const [include, order] = getGlobalIncludes(
      whereOptions.includes ?? {},
      prisonAdminUser,
    )

    return flat(
      await captureSql(() =>
        repository.Case.findAll({
          attributes: ['id'],
          include,
          where: whereOptions.where,
          order,
        }),
      ),
    )
  }

  const rowSql = async (tableType: CaseTableType) => {
    const columnKeys = caseTables[tableType].columnKeys
    const whereOptions = caseTableWhereOptions[tableType](prisonAdminUser)
    const [include, order] = getAllIncludes(
      whereOptions.includes ?? {},
      columnKeys,
      prisonAdminUser,
    )

    return flat(
      await captureSql(() =>
        repository.Case.findAll({
          attributes: getAttributes(columnKeys, prisonAdminUser),
          include,
          where: whereOptions.where,
          order,
        }),
      ),
    )
  }

  const completedVerdictAppeal = `EXISTS ( SELECT 1 FROM "appeal_case" ac WHERE ac."case_id" = "Case"."id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' )`

  const sentToPrisonAdmin = `("defendants"."is_sent_to_prison_admin" = true AND ("defendants"."indictment_review_decision" = 'ACCEPT' OR ${completedVerdictAppeal} ))`

  // The case-level rule: a defendant of the case is sent, on either verdict.
  const hasDefendantSentToPrisonAdmin = `EXISTS ( SELECT 1 FROM defendant WHERE defendant.case_id = "Case".id AND defendant.is_sent_to_prison_admin = TRUE AND ( defendant.indictment_review_decision = 'ACCEPT' OR ${completedVerdictAppeal} ) )`

  describe('access', () => {
    it('gives the prison admin a case with a defendant sent on either verdict', async () => {
      const accessOptions = userAccessWhereOptions(prisonAdminUser)

      const sql = flat(
        await captureSql(() =>
          repository.Case.findAll({
            attributes: ['id'],
            where: accessOptions.where,
          }),
        ),
      )

      expect(sql).toContain(hasDefendantSentToPrisonAdmin)
      expect(sql).not.toContain('NOT EXISTS')
    })

    it.each(lists)('asks the same of the cases of %s', async (tableType) => {
      expect(await membershipSql(tableType)).toContain(
        hasDefendantSentToPrisonAdmin,
      )
    })
  })

  describe('membership', () => {
    it('lists a sent defendant the prison admin has yet to register, on either verdict', async () => {
      const sql = await membershipSql(
        CaseTableType.PRISON_ADMIN_INDICTMENTS_SENT_TO_PRISON_ADMIN,
      )

      expect(sql).toContain(
        `(${sentToPrisonAdmin} AND "defendants"."is_registered_in_prison_system" IS NOT true)`,
      )
    })

    it('lists a sent defendant the prison admin has registered, on either verdict', async () => {
      const sql = await membershipSql(
        CaseTableType.PRISON_ADMIN_INDICTMENTS_REGISTERED_RULING,
      )

      expect(sql).toContain(
        `(${sentToPrisonAdmin} AND "defendants"."is_registered_in_prison_system" = true)`,
      )
    })

    // The condition is correlated to the case, so membership needs no join;
    // the join belongs to the columns that read the appeal.
    it.each(lists)(
      'joins the verdict appeal on the row query of %s, not on membership',
      async (tableType) => {
        expect(await membershipSql(tableType)).not.toContain(
          '"verdictAppealCase"',
        )

        const sql = await rowSql(tableType)

        expect(sql).toContain(
          `LEFT OUTER JOIN "appeal_case" AS "verdictAppealCase" ON "Case"."id" = "verdictAppealCase"."case_id" AND "verdictAppealCase"."appeal_type" = 'VERDICT'`,
        )
        expect(sql).toContain('"verdictAppealCase"."appeal_case_number"')
        // The row decides from the state whether the appeal is completed.
        expect(sql).toContain('"verdictAppealCase"."appeal_state"')
        expect(sql).toContain('"verdictAppealCase"."appeal_ruling_type"')
      },
    )
  })

  describe('rows', () => {
    const caseWith = (verdictAppealCase?: Record<string, unknown>) => {
      const json = {
        id: 'case_id',
        courtCaseNumber: 'S-222/2021',
        policeCaseNumbers: ['007-2020-56798'],
        court: { name: 'Héraðsdómur Reykjavíkur' },
        indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
        defendants: [
          { id: 'defendant_1', eventLogs: [], verdicts: [] },
          { id: 'defendant_2', eventLogs: [], verdicts: [] },
        ],
        verdictAppealCase,
      }

      return {
        ...json,
        verdictAppealCase: verdictAppealCase && {
          ...verdictAppealCase,
          toJSON: () => verdictAppealCase,
        },
        toJSON: () => json,
      } as unknown as repository.Case
    }

    const cellsOf = (tableType: CaseTableType, theCase: repository.Case) =>
      toDisplayCases(
        [theCase],
        caseTableWhereOptions[tableType](prisonAdminUser).displayCases,
      ).map((row) =>
        caseTables[tableType].columnKeys
          .slice(0, 3)
          .map(
            (key) =>
              caseTableCellGenerators[key].generate(row, prisonAdminUser).value,
          ),
      )

    it.each(lists)(
      'shows the case number and the type that follow the court of appeals in %s',
      (tableType) => {
        expect(caseTables[tableType].columnKeys).toEqual([
          'caseNumberAfterVerdictAppeal',
          'defendants',
          'rulingTypeAfterVerdictAppeal',
          'punishmentType',
          'prisonAdminReceivalDate',
          'prisonAdminState',
        ])
      },
    )

    const appealed = (defendantId: string, created = '2026-01-10') => ({
      eventType: AppealEventType.APPEALED,
      defendantId,
      userRole: UserRole.DEFENDER,
      created,
    })

    const completedAppeal = (appealEventLogs: unknown[]) => ({
      id: 'verdict_appeal_id',
      appealCaseNumber: '555/2026',
      appealState: AppealCaseState.COMPLETED,
      appealRulingType: AppealRulingType.RULING,
      appealEventLogs,
    })

    const appealNumbers = {
      strList: ['555/2026', 'HDR: S-222/2021', '007-2020-56798'],
      hasCheckMark: false,
    }
    const districtNumbers = {
      strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
      hasCheckMark: false,
    }
    const appealType = { color: 'blueberry', text: 'Úrskurður' }
    const districtType = { color: 'darkerBlue', text: 'Dómur' }

    it.each(lists)(
      'gives each defendant party to the appeal a row that carries the court of appeals number and outcome in %s',
      (tableType) => {
        const cells = cellsOf(
          tableType,
          caseWith(
            completedAppeal([appealed('defendant_1'), appealed('defendant_2')]),
          ),
        )

        expect(cells).toEqual([
          [appealNumbers, expect.anything(), appealType],
          [appealNumbers, expect.anything(), appealType],
        ])
      },
    )

    // Only defendant_1 appealed; defendant_2 accepted the district court
    // verdict and was sent on it.
    it.each(lists)(
      'shows the district court verdict for a co-defendant who was no party to the appeal in %s',
      (tableType) => {
        const cells = cellsOf(
          tableType,
          caseWith(completedAppeal([appealed('defendant_1')])),
        )

        expect(cells).toEqual([
          [appealNumbers, expect.anything(), appealType],
          [districtNumbers, expect.anything(), districtType],
        ])
      },
    )

    it.each(lists)(
      'shows the district court verdict for a defendant whose appeal was withdrawn in %s',
      (tableType) => {
        const cells = cellsOf(
          tableType,
          caseWith(
            completedAppeal([
              appealed('defendant_1'),
              appealed('defendant_2'),
              {
                ...appealed('defendant_2', '2026-01-20'),
                eventType: AppealEventType.APPEAL_WITHDRAWN,
              },
            ]),
          ),
        )

        expect(cells).toEqual([
          [appealNumbers, expect.anything(), appealType],
          [districtNumbers, expect.anything(), districtType],
        ])
      },
    )

    it.each(lists)(
      'shows a row without a completed verdict appeal as before in %s',
      (tableType) => {
        for (const verdictAppealCase of [
          undefined,
          {
            id: 'verdict_appeal_id',
            appealCaseNumber: '555/2026',
            appealState: AppealCaseState.RECEIVED,
            appealRulingType: AppealRulingType.RULING,
          },
        ]) {
          const cells = cellsOf(tableType, caseWith(verdictAppealCase))

          expect(cells).toHaveLength(2)

          for (const [caseNumber, , rulingType] of cells) {
            expect(caseNumber).toEqual({
              strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
              hasCheckMark: false,
            })
            expect(rulingType).toEqual({ color: 'darkerBlue', text: 'Dómur' })
          }
        }
      },
    )
  })
})
