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
import { type CaseTableRowCase, toDisplayCases } from './caseTable.types'
import {
  getAllIncludes,
  getAttributes,
  getGlobalIncludes,
} from './caseTable.utils'
import { caseTableWhereOptions } from './caseTable.whereOptions'

/**
 * A case comes back to the public prosecution office once the court of appeals
 * has completed the verdict appeal.
 *
 * It goes straight to the review list, for the defendants the appeal concerned
 * and no others, and is told apart there by the court of appeals' case number.
 * A co-defendant who neither appealed nor was appealed against stays where the
 * district court verdict puts them, on rows that say nothing of the appeal. A
 * defendant the appeal concerned leaves the
 * review list when the prosecutor who argued the appeal has decided on the
 * court of appeals verdict: for the reviewed list if the public prosecution
 * accepts it, for the leave to appeal list if it does not. An accepted verdict
 * moves on from the reviewed list to the list of expired appeal periods when
 * its appeal window has closed. Which list a case is
 * in is decided in SQL the where options only hint at, so that is asserted on
 * the SQL; which rows carry the court of appeals' number is decided when the
 * rows are built, and is asserted on the rows.
 */
describe('public prosecution office lists after a verdict appeal', () => {
  const officeUser = {
    id: 'office_user_id',
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: {
      id: 'public_prosecutors_office_id',
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  } as User

  beforeAll(initCaseTableModels)

  const flat = (sql: string) => sql.replace(/\s+/g, ' ')

  const membershipSql = async (tableType: CaseTableType) => {
    const whereOptions = caseTableWhereOptions[tableType](officeUser)
    const [include, order] = getGlobalIncludes(
      whereOptions.includes ?? {},
      officeUser,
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
    const whereOptions = caseTableWhereOptions[tableType](officeUser)
    const [include, order] = getAllIncludes(
      whereOptions.includes ?? {},
      columnKeys,
      officeUser,
    )

    return flat(
      await captureSql(() =>
        repository.Case.findAll({
          attributes: getAttributes(columnKeys, officeUser),
          include,
          where: whereOptions.where,
          order,
        }),
      ),
    )
  }

  const caseWith = (
    verdictAppealCase?: Record<string, unknown>,
    overrides: Record<string, unknown> = {},
  ) => {
    const defendants = [
      { id: 'defendant_1', eventLogs: [] },
      { id: 'defendant_2', eventLogs: [] },
    ]
    const json = {
      id: 'case_id',
      courtCaseNumber: 'S-222/2021',
      policeCaseNumbers: ['007-2020-56798'],
      court: { name: 'Héraðsdómur Reykjavíkur' },
      rulingDate: new Date('2026-03-02T12:00:00Z'),
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      indictmentReviewer: { name: 'District Reviewer' },
      appealProsecutor: { name: 'Appeal Prosecutor' },
      defendants,
      verdictAppealCase,
      ...overrides,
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

  // The first defendant appealed; the second neither appealed nor was
  // appealed against.
  const firstDefendantAppealed = [
    {
      defendantId: 'defendant_1',
      eventType: AppealEventType.APPEALED,
      userRole: UserRole.DEFENDER,
    },
  ]

  const completedCase = () =>
    caseWith({
      id: 'verdict_appeal_id',
      appealCaseNumber: '555/2026',
      appealState: AppealCaseState.COMPLETED,
      appealEventLogs: firstDefendantAppealed,
    })

  const rowsOf = (tableType: CaseTableType, theCase: repository.Case) =>
    toDisplayCases(
      [theCase],
      caseTableWhereOptions[tableType](officeUser).displayCases,
    )

  const completedVerdictAppeal = `EXISTS ( SELECT 1 FROM "appeal_case" ac WHERE ac."case_id" = "Case"."id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' )`

  // The court of appeals verdict is the one that counts for the defendant: the
  // verdict appeal is completed and the defendant stands as an appellant of
  // it, on either side.
  const appealVerdictInEffect = `EXISTS ( SELECT 1 FROM "appeal_case" ac JOIN "appeal_event_log" appealed ON appealed."appeal_case_id" = ac."id" WHERE ac."case_id" = "defendants"."case_id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' AND appealed."defendant_id" = "defendants"."id" AND appealed."event_type" = 'APPEALED' AND NOT EXISTS ( SELECT 1 FROM "appeal_event_log" later WHERE later."appeal_case_id" = ac."id" AND later."defendant_id" = appealed."defendant_id" AND later."event_type" IN ('APPEALED', 'APPEAL_WITHDRAWN') AND (later."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) = (appealed."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) AND ( later."created" > appealed."created" OR ( later."created" = appealed."created" AND later."event_type" = 'APPEAL_WITHDRAWN' ) ) ) )`

  describe('the review list', () => {
    // A case has a reviewer before it can go to the court of appeals, so the
    // case level asks for nothing more than it did: the completed appeal only
    // decides which defendants get a row, once for each round.
    it('still asks only for a reviewer at the case level', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
      )

      expect(sql).toContain('"Case"."indictment_reviewer_id" IS NOT NULL')
      expect(sql.split('"appeal_case"')).toHaveLength(3)
    })

    // The defendants join decides which rows the case gets. A defendant
    // awaiting the district court review qualifies as before; a completed
    // verdict appeal qualifies each defendant it concerned that the public
    // prosecution has not yet decided on, whatever the district court review
    // said of them. For those it also ends the district court round: a
    // defendant it left undecided - the defence can appeal before the
    // reviewer decides, and the decision is locked from then on - must leave
    // the list once the court of appeals verdict is decided on.
    //
    // Both halves ask the same question of the defendant, one negated, so a
    // defendant is in exactly one round: a co-defendant the appeal did not
    // concern is not brought back by it, and is not dropped by it either.
    it('lists the defendants awaiting a decision on the court of appeals verdict', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
      )

      expect(sql).toContain(
        `((("defendants"."indictment_review_decision" IS NULL AND "defendants"."is_closed_without_enforcement" IS NOT true) AND NOT ${appealVerdictInEffect} ) OR ( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision" IS NULL))`,
      )
    })

    // The membership query says everything it needs with the correlated
    // condition; the join belongs to the columns that read the appeal.
    it('joins the verdict appeal on the row query, not on membership', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
        ),
      ).not.toContain('"verdictAppealCase"')

      const sql = await rowSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
      )

      expect(sql).toContain(
        `LEFT OUTER JOIN "appeal_case" AS "verdictAppealCase" ON "Case"."id" = "verdictAppealCase"."case_id" AND "verdictAppealCase"."appeal_type" = 'VERDICT'`,
      )
      expect(sql).toContain('"verdictAppealCase"."appeal_case_number"')
      // The row decides from the state whether the appeal is completed.
      expect(sql).toContain('"verdictAppealCase"."appeal_state"')
      // What the type, deadline and prosecutor columns read once it is.
      expect(sql).toContain('"verdictAppealCase"."appeal_ruling_type"')
      expect(sql).toContain('"verdictAppealCase"."appeal_ruling_date"')
      expect(sql).toContain('AS "appealProsecutor"')
    })

    // A guard, not a test of a change: the review list has never read the
    // acquittal on record. Before the decision an acquitted defendant is in
    // review like any other, and it is the other lists that wait for the
    // decision.
    it('does not read the acquittal recorded on the court of appeals verdict', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
        ),
      ).not.toContain(
        'appeal_verdict.is_acquitted_by_public_prosecution_office',
      )
    })

    it('shows the case number that carries the court of appeals number', () => {
      expect(
        caseTables[
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW
        ].columnKeys[0],
      ).toBe('caseNumberAfterVerdictAppeal')
    })
  })

  it('takes a case off the appealed list once its verdict appeal is completed', async () => {
    const sql = await membershipSql(
      CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED,
    )

    expect(sql).toContain(
      `"Case"."indictment_reviewer_id" IS NOT NULL AND NOT ${completedVerdictAppeal}`,
    )
  })

  // While the verdict is under appeal the office's appealed list follows the
  // appeal: the court of appeals' number in the case number cell, and how far
  // the appeal has come. The rows stay about the case, one per defendant.
  describe('the appealed list', () => {
    it('joins the verdict appeal on the row query, not on membership', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED,
        ),
      ).not.toContain('"verdictAppealCase"')

      const sql = await rowSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED,
      )

      expect(sql).toContain(
        `LEFT OUTER JOIN "appeal_case" AS "verdictAppealCase" ON "Case"."id" = "verdictAppealCase"."case_id" AND "verdictAppealCase"."appeal_type" = 'VERDICT'`,
      )
      expect(sql).toContain('"verdictAppealCase"."appeal_case_number"')
      // What the progress is read off.
      expect(sql).toContain('"verdictAppealCase"."appeal_state"')
      expect(sql).toContain('"verdictAppealCase"."verdict_appeal_status"')

      // The rest of it is loaded beside the row query, each by its own. The
      // event logs are the type column's, for the acquittal on record.
      const [include] = getAllIncludes(
        {},
        caseTables[CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED]
          .columnKeys,
        officeUser,
      )
      const verdictAppealInclude = (
        include as { as?: string; include?: { as?: string }[] }[]
      ).find((node) => node.as === 'verdictAppealCase')

      expect(
        verdictAppealInclude?.include?.map((node) => node.as).sort(),
      ).toEqual([
        'appealEventLogs',
        'courtSessions',
        'sentAppealSummonses',
        'statementDeadlines',
      ])
    })

    it('shows the type and the progress between the defendant and the review decision', () => {
      expect(
        caseTables[CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED]
          .columnKeys,
      ).toEqual([
        'caseNumberUnderVerdictAppeal',
        'defendants',
        'rulingType',
        'verdictAppealProgressUnderVerdictAppeal',
        'indictmentReviewDecision',
        'subpoenaServiceState',
      ])
    })
  })

  const appealAcquittal = `EXISTS ( SELECT 1 FROM appeal_verdict WHERE appeal_verdict.defendant_id = defendants.id AND appeal_verdict.is_acquitted_by_public_prosecution_office = TRUE )`

  // The office has marked the court of appeals verdict as appealed to the
  // supreme court.
  const appealedToSupremeCourt = `EXISTS ( SELECT 1 FROM appeal_verdict WHERE appeal_verdict.defendant_id = "defendants".id AND appeal_verdict.appeal_date IS NOT NULL )`

  // Accepted by the public prosecution, not an acquittal and not appealed to
  // the supreme court: a court of appeals verdict that waits for its appeal
  // window to close.
  const awaitsEnforcement = `(( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision" = 'ACCEPT') AND NOT (( ${appealVerdictInEffect} AND ${appealAcquittal})) AND NOT ${appealedToSupremeCourt})`

  const cutoff = `((date_trunc('day', NOW() AT TIME ZONE 'UTC') - INTERVAL '28 days') AT TIME ZONE 'UTC')`

  // The appeal window of the court of appeals verdict has closed: the same
  // text in both lists it moves a defendant between, but for the negation.
  const appealWindowHasClosed = `EXISTS ( SELECT 1 FROM appeal_verdict JOIN "appeal_case" ac ON ac."id" = appeal_verdict.appeal_case_id WHERE appeal_verdict.defendant_id = "defendants".id AND appeal_verdict.service_decision_confirmed_date IS NOT NULL AND ( ( appeal_verdict.service_requirement IN ('NOT_REQUIRED', 'NOT_APPLICABLE') AND ac."appeal_ruling_date" < ${cutoff} ) OR ( appeal_verdict.service_requirement = 'REQUIRED' AND appeal_verdict.service_status IN ('ELECTRONICALLY', 'DEFENDER', 'IN_PERSON', 'LEGAL_PAPER') AND appeal_verdict.service_date < ${cutoff} ) ) )`

  describe('the reviewed list', () => {
    // An accepted court of appeals verdict is an alternative to the district
    // court rule, not an addition to it: the district court review of such a
    // defendant may well have been to appeal. What applies to both - not sent
    // to enforcement, not closed without it - stays outside the choice.
    //
    // The district court rule does not ask about the verdict appeal at all. A
    // co-defendant whose district court verdict was accepted and is still
    // waiting to be served stays here when the appeal is completed, beside
    // the review list: the office keeps following that defendant's own
    // progress while it processes the completed appeal.
    //
    // An accepted acquittal is not waiting for anything, so it is kept out -
    // it is in the list of acquittals, as an acquittal by the district court
    // is. Only where the court of appeals verdict is the one that counts for
    // the defendant. A co-defendant the appeal did not concern is still
    // listed, as before: this rule has never asked what their district court
    // verdict says.
    //
    // Nor is a verdict whose appeal window has closed: it is in the list of
    // expired appeal periods. Anything short of a record that says so - no
    // appeal verdict, a service decision not confirmed, a verdict not served
    // - is not a closed window, and the defendant stays here.
    it('lists a defendant whose court of appeals verdict is accepted, beside the district court rule', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED,
      )

      expect(sql).toContain(
        `("defendants"."is_sent_to_prison_admin" IS NOT true AND "defendants"."is_closed_without_enforcement" IS NOT true AND ((${awaitsEnforcement} AND NOT ${appealWindowHasClosed}) OR ("defendants"."indictment_review_decision" = 'ACCEPT' AND `,
      )
      // The district court rule keeps everything it asked before it became
      // one of two: a judgment, inside its appeal window.
      expect(sql).toContain(
        `>= ((date_trunc('day', NOW() AT TIME ZONE 'UTC') - INTERVAL '28 days') AT TIME ZONE 'UTC')) AND verdict.created = ( SELECT MAX(v2.created) FROM verdict v2 WHERE v2.defendant_id = "defendants".id ) )) AND "Case"."indictment_ruling_decision" = 'RULING')))) WHERE`,
      )
      // The completed appeal beside the decision, the standing appeal of the
      // defendant the acquittal is asked of, and the appeal whose date the
      // window of a verdict that needs no service runs from.
      expect(sql.split('"appeal_case"')).toHaveLength(4)
    })

    // What the reviewed list lets go of is what the list of acquittals takes:
    // the same decision and the same acquittal, to the letter, so that an
    // accepted court of appeals acquittal is in exactly one of the two.
    it('hands an accepted court of appeals acquittal over to the list of acquittals', async () => {
      const accepted = `( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision" = 'ACCEPT')`
      const acquittal = `( ${appealVerdictInEffect} AND ${appealAcquittal})`

      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED,
        ),
      ).toContain(
        `(${accepted} AND NOT (${acquittal}) AND NOT ${appealedToSupremeCourt})`,
      )
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_ACQUITTED,
        ),
      ).toContain(
        `(${accepted} AND ${acquittal} AND NOT ${appealedToSupremeCourt})`,
      )
    })

    // What the reviewed list lets go of when the appeal window closes is what
    // the list of expired appeal periods takes: the same verdict and the same
    // window, to the letter, so that a defendant is in exactly one of the two.
    // The negation is asserted for its own sake - an Op.not around a bare
    // literal is dropped without a word, and both lists would then hold the
    // closed windows and neither the open ones.
    it('hands a court of appeals verdict over to the list of expired appeal periods when its appeal window has closed', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED,
        ),
      ).toContain(`(${awaitsEnforcement} AND NOT ${appealWindowHasClosed})`)
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
        ),
      ).toContain(`(${awaitsEnforcement} AND ${appealWindowHasClosed})`)
    })

    it('shows the case number that carries the court of appeals number', () => {
      expect(
        caseTables[CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED]
          .columnKeys[0],
      ).toBe('caseNumberAfterVerdictAppeal')
      expect(
        rowsOf(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED,
          completedCase(),
        ).map((row) => row.completedVerdictAppeal?.appealCaseNumber),
      ).toEqual(['555/2026', undefined])
    })
  })

  describe('the list of expired appeal periods', () => {
    const expiredSql = () =>
      membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
      )

    // An accepted court of appeals verdict is an alternative to the district
    // court rule here too, and for the same reason: the district court review
    // of a defendant who went to the court of appeals may have been to
    // appeal, or never made. So the accepted district court review, which
    // used to be asked of every defendant on the list, is now asked inside
    // the district court rule only. Not sent to enforcement and not closed
    // without it apply to both, and stay outside the choice.
    it('lists a defendant whose accepted court of appeals verdict is past its appeal window, beside the district court rule', async () => {
      const sql = await expiredSql()

      expect(sql).toContain(
        `("defendants"."is_sent_to_prison_admin" IS NOT true AND "defendants"."is_closed_without_enforcement" IS NOT true AND ((${awaitsEnforcement} AND ${appealWindowHasClosed}) OR ("defendants"."indictment_review_decision" = 'ACCEPT' AND ("Case"."indictment_ruling_decision" = 'FINE' OR ("Case"."ruling_date" < ${cutoff} AND EXISTS ( SELECT 1 FROM verdict `,
      )
      // The district court rule ends as it did: a served verdict past its
      // window.
      expect(sql).toContain(
        `AND verdict.service_date < ${cutoff} AND verdict.created = ( SELECT MAX(v2.created) FROM verdict v2 WHERE v2.defendant_id = "defendants".id ) ))))) WHERE`,
      )
      expect(
        sql.split('"defendants"."indictment_review_decision"'),
      ).toHaveLength(2)
      expect(sql.split('"appeal_case"')).toHaveLength(4)
    })

    // The window is read off the record of the court of appeals verdict, and
    // only off a service decision the office has confirmed: a draft can still
    // change which date the window runs from.
    it('asks for a confirmed service decision', async () => {
      expect(await expiredSql()).toContain(
        `WHERE appeal_verdict.defendant_id = "defendants".id AND appeal_verdict.service_decision_confirmed_date IS NOT NULL AND (`,
      )
    })

    // A verdict that is not served: the window runs from the date the court
    // of appeals recorded for its conclusion, on the appeal the verdict
    // belongs to. That is a verdict that needs no service, and one given with
    // the defendant there. The district court round writes the verdict date
    // as the service date of the latter and counts from that; nothing writes
    // a service date on a court of appeals verdict but its service, so a
    // window counted from one would never close.
    it('counts the window of a verdict that is not served from the date of the court of appeals verdict', async () => {
      const sql = await expiredSql()

      expect(sql).toContain(
        `FROM appeal_verdict JOIN "appeal_case" ac ON ac."id" = appeal_verdict.appeal_case_id`,
      )
      expect(sql).toContain(
        `( appeal_verdict.service_requirement IN ('NOT_REQUIRED', 'NOT_APPLICABLE') AND ac."appeal_ruling_date" < ${cutoff} )`,
      )
    })

    // A verdict that is to be served: the window runs from its service, and
    // an attempt that failed is not a service though it carries a date - the
    // web says the same in isCourtOfAppealsVerdictServed. The comparison with
    // a missing date is not true either, so an unserved verdict stays in the
    // reviewed list.
    it('counts the window of a verdict that is to be served from a successful service', async () => {
      const sql = await expiredSql()

      expect(sql).toContain(
        `( appeal_verdict.service_requirement = 'REQUIRED' AND appeal_verdict.service_status IN ('ELECTRONICALLY', 'DEFENDER', 'IN_PERSON', 'LEGAL_PAPER') AND appeal_verdict.service_date < ${cutoff} )`,
      )
      expect(sql).not.toContain(`'FAILED'`)
    })

    // What the defendant said of appealing the court of appeals verdict moves
    // nothing, as in the district court round.
    it('does not ask for the stance of the defendant', async () => {
      expect(await expiredSql()).not.toContain('appeal_verdict.appeal_decision')
    })

    it('still asks for a reviewer and a judgment or a fine at the case level', async () => {
      expect(await expiredSql()).toContain(
        `("Case"."indictment_reviewer_id" IS NOT NULL AND "Case"."indictment_ruling_decision" IN ('RULING', 'FINE'))`,
      )
    })

    // The number is the court of appeals' on a row that carries a completed
    // verdict appeal - every defendant of such a case, also a co-defendant
    // the appeal did not concern. The type is the court of appeals' only for
    // a defendant who is party to the appeal. Both are the district court's
    // on every other row.
    it('shows the case number and the type that follow the court of appeals', () => {
      expect(
        caseTables[
          CaseTableType
            .PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED
        ].columnKeys,
      ).toEqual([
        'caseNumberAfterVerdictAppeal',
        'defendants',
        'rulingTypeAfterVerdictAppeal',
      ])
    })

    const cells = (row: CaseTableRowCase) => [
      (
        caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
          row,
          officeUser,
        ).value as { strList: string[] }
      ).strList,
      (
        caseTableCellGenerators.rulingTypeAfterVerdictAppeal.generate(
          row,
          officeUser,
        ).value as { text?: string } | undefined
      )?.text,
    ]

    it('answers number and type from a completed verdict appeal for the defendant it concerned only', () => {
      const rows = rowsOf(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
        caseWith({
          id: 'verdict_appeal_id',
          appealCaseNumber: '555/2026',
          appealState: AppealCaseState.COMPLETED,
          appealRulingType: AppealRulingType.RULING,
          appealEventLogs: firstDefendantAppealed,
        }),
      )

      expect(rows.map((row) => row.defendants?.map((d) => d.id))).toEqual([
        ['defendant_1'],
        ['defendant_2'],
      ])

      expect(cells(rows[0])).toEqual([
        ['555/2026', 'HDR: S-222/2021', '007-2020-56798'],
        'Úrskurður',
      ])
      // The co-defendant is here on the district court verdict, a judgment.
      expect(cells(rows[1])).toEqual([
        ['', 'HDR: S-222/2021', '007-2020-56798'],
        'Dómur',
      ])

      for (const row of rows) {
        // The row is about the case, not the appeal - see the rows below.
        expect(row.appeal).toBeUndefined()
      }
    })

    it.each([
      ['a judgment', CaseIndictmentRulingDecision.RULING, 'Dómur'],
      ['a fine', CaseIndictmentRulingDecision.FINE, 'Viðurlagaákvörðun'],
    ])(
      'answers number and type from the district court round for %s that never went to the court of appeals',
      (_, indictmentRulingDecision, expectedType) => {
        const rows = rowsOf(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
          caseWith(undefined, { indictmentRulingDecision }),
        )

        expect(rows).toHaveLength(2)

        for (const row of rows) {
          expect(cells(row)).toEqual([
            ['', 'HDR: S-222/2021', '007-2020-56798'],
            expectedType,
          ])
        }
      },
    )

    // The row query has to fetch what the two columns read off the appeal.
    it('joins the verdict appeal on the row query, not on membership', async () => {
      expect(await expiredSql()).not.toContain('"verdictAppealCase"')

      const sql = await rowSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
      )

      expect(sql).toContain(
        `LEFT OUTER JOIN "appeal_case" AS "verdictAppealCase" ON "Case"."id" = "verdictAppealCase"."case_id" AND "verdictAppealCase"."appeal_type" = 'VERDICT'`,
      )
      expect(sql).toContain('"verdictAppealCase"."appeal_case_number"')
      expect(sql).toContain('"verdictAppealCase"."appeal_state"')
      expect(sql).toContain('"verdictAppealCase"."appeal_ruling_type"')
    })
  })

  describe('the leave to appeal list', () => {
    // The defendant asking for leave to appeal the district court verdict, or
    // the public prosecution asking for leave to appeal the court of appeals
    // verdict. Either way not a defendant closed without enforcement.
    //
    // The defendant's request about the district court verdict counts while
    // that verdict is the one in effect for them: a co-defendant the appeal did
    // not concern stays here when it is completed, beside the review list.
    //
    // Once the court of appeals verdict is in effect the request is about that
    // verdict, and the appeal date the defendant's own appeal left on the
    // district court verdict does not keep them out. Neither side's request
    // is listed once the verdict has been appealed to the supreme court.
    it('lists a request for leave in either round until the supreme court has the verdict', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REQUESTED_APPEAL,
      )

      expect(sql).toContain(
        `("defendants"."is_closed_without_enforcement" IS NOT true AND (` +
          `(EXISTS ( SELECT 1 FROM verdict WHERE verdict.defendant_id = defendants.id AND verdict.defendant_has_requested_appeal = TRUE AND verdict.appeal_date IS NULL AND verdict.created = ( SELECT MAX(v2.created) FROM verdict v2 WHERE v2.defendant_id = defendants.id ) ) AND NOT ${appealVerdictInEffect} )` +
          ` OR ( ${appealVerdictInEffect} AND EXISTS ( SELECT 1 FROM verdict WHERE verdict.defendant_id = "defendants".id AND verdict.defendant_has_requested_appeal = TRUE AND verdict.created = ( SELECT MAX(v2.created) FROM verdict v2 WHERE v2.defendant_id = "defendants".id ) ) AND NOT ${appealedToSupremeCourt})` +
          ` OR (( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision" = 'REQUEST_LEAVE_TO_APPEAL') AND NOT ${appealedToSupremeCourt})))`,
      )
      // The verdict in effect is asked once in each of the three rules.
      expect(sql.split('"appeal_case"')).toHaveLength(4)
    })

    it('shows the case number that carries the court of appeals number', () => {
      expect(
        caseTables[
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REQUESTED_APPEAL
        ].columnKeys[0],
      ).toBe('caseNumberAfterVerdictAppeal')
      expect(
        rowsOf(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REQUESTED_APPEAL,
          completedCase(),
        ).map((row) => row.completedVerdictAppeal?.appealCaseNumber),
      ).toEqual(['555/2026', undefined])
    })
  })

  describe('the supreme court list', () => {
    // The mark counts only beside the verdict it is about: it stays on the
    // record if a completed appeal is reopened.
    it('lists a defendant whose court of appeals verdict is in effect and marked as appealed', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_SUPREME_COURT,
      )

      expect(sql).toContain(
        `("defendants"."is_closed_without_enforcement" IS NOT true AND ${appealVerdictInEffect} AND ${appealedToSupremeCourt})`,
      )
      expect(sql).toContain('"Case"."indictment_reviewer_id" IS NOT NULL')
    })

    it('answers from the court of appeals on the row of the defendant', () => {
      const [row] = rowsOf(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_SUPREME_COURT,
        completedCase(),
      )

      expect(row.completedVerdictAppeal?.appealCaseNumber).toBe('555/2026')
    })
  })

  describe('the sent to prison admin list', () => {
    // A court of appeals verdict is sent for enforcement without an accepted
    // district court review to go by: that review may have been to appeal, or
    // never made. The completed verdict appeal is an alternative to it, so a
    // defendant sent after the appeal is still on a list of the office - the
    // reviewed list lets go of anyone sent. Being sent stays outside the
    // choice.
    //
    // The completed appeal is asked of the case, not of the defendant: a
    // co-defendant the appeal did not concern who has been sent - the office
    // can send a served verdict the reviewer has not decided on - stays on
    // this list, as on the prison admin's, and is not handed back to review
    // alone.
    it('lists every sent defendant of a completed verdict appeal, beside the district court rule', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_SENT_TO_PRISON_ADMIN,
      )

      expect(sql).toContain(
        `("defendants"."is_sent_to_prison_admin" = true AND ("defendants"."indictment_review_decision" = 'ACCEPT' OR ${completedVerdictAppeal} ))`,
      )
      expect(sql.split('"appeal_case"')).toHaveLength(2)
    })

    // A guard rather than a change: the list never asked what the public
    // prosecution decided on the court of appeals verdict, and must not start
    // to - the verdict can be sent once it is served, before there is a
    // decision.
    it('does not ask for a decision on the court of appeals verdict', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_SENT_TO_PRISON_ADMIN,
        ),
      ).not.toContain('"appeal_verdict_review_decision"')
    })

    it('still asks only for a reviewer at the case level', async () => {
      expect(
        await membershipSql(
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_SENT_TO_PRISON_ADMIN,
        ),
      ).toContain('"Case"."indictment_reviewer_id" IS NOT NULL')
    })
  })

  // A decision is only ever asked about beside the court of appeals verdict
  // being the one in effect for the defendant, which takes a completed verdict
  // appeal. It cannot be taken before the court completes the appeal, but a
  // completed appeal can be reopened, and the decision then describes a
  // verdict that is no longer out. Nor does a decision left on a co-defendant
  // the appeal did not concern put them on a list.
  it.each([
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW,
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REVIEWED,
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEAL_PERIOD_EXPIRED,
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_REQUESTED_APPEAL,
  ])(
    'asks %s for the decision only of a defendant the court of appeals verdict counts for',
    async (tableType) => {
      const sql = await membershipSql(tableType)

      expect(sql.split('"appeal_verdict_review_decision"')).toHaveLength(2)
      expect(sql).toContain(
        `( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision"`,
      )
    },
  )

  // The other lists say nothing about a completed verdict appeal, except the
  // list of acquittals, which caseTable.publicProsecutionOfficeAcquitted.spec
  // covers, and the lists above. The list of new cases needs no rule: a
  // returning case already has a reviewer. And closing a defendant without
  // enforcement is the same whichever verdict was the last.
  it.each([
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_NEW,
    CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_CLOSED_WITHOUT_ENFORCEMENT,
  ])('leaves %s as it was', async (tableType) => {
    expect(await membershipSql(tableType)).not.toContain('"appeal_case"')
  })

  describe('rows', () => {
    // Through the list's own displayCases, as the service builds rows: the
    // number depends on the list naming the expander that carries the appeal.
    const inReviewRows = (theCase: repository.Case) =>
      toDisplayCases(
        [theCase],
        caseTableWhereOptions[
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_IN_REVIEW
        ](officeUser).displayCases,
      )

    const caseNumberCell = (row: CaseTableRowCase) =>
      caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
        row,
        officeUser,
      ).value

    // The membership query decides which defendants are listed; a row then
    // has to say which round it is there for. Both defendants of a case can be
    // on the list at once - one back from the court of appeals, one whose
    // district court verdict the reviewer has yet to decide on - and only the
    // first is told apart by the court of appeals' number.
    it('carries the completed verdict appeal on the row of a defendant it concerned, and on no other', () => {
      const rows = inReviewRows(completedCase())

      expect(rows.map((row) => row.defendants?.map((d) => d.id))).toEqual([
        ['defendant_1'],
        ['defendant_2'],
      ])

      expect(caseNumberCell(rows[0])).toEqual(
        expect.objectContaining({
          strList: ['555/2026', 'HDR: S-222/2021', '007-2020-56798'],
        }),
      )
      expect(rows[1].completedVerdictAppeal).toBeUndefined()
      expect(caseNumberCell(rows[1])).toEqual(
        expect.objectContaining({
          strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
        }),
      )

      for (const row of rows) {
        // The row is about the case, not the appeal: it must open the case and
        // offer no appeal action, which is what an appeal id on the row means.
        expect(row.appeal).toBeUndefined()
      }
    })

    // Withdrawn before the court ruled, the appeal no longer concerns the
    // defendant: they are back with the district court verdict, for now.
    it.each([
      ['nobody appealed', []],
      [
        'the defendant withdrew their appeal',
        [
          {
            ...firstDefendantAppealed[0],
            created: new Date('2026-05-01T10:00:00Z'),
          },
          {
            ...firstDefendantAppealed[0],
            eventType: AppealEventType.APPEAL_WITHDRAWN,
            created: new Date('2026-05-02T10:00:00Z'),
          },
        ],
      ],
    ])(
      'carries the completed verdict appeal on no row when %s',
      (_, appealEventLogs) => {
        const rows = inReviewRows(
          caseWith({
            id: 'verdict_appeal_id',
            appealCaseNumber: '555/2026',
            appealState: AppealCaseState.COMPLETED,
            appealEventLogs,
          }),
        )

        expect(rows).toHaveLength(2)

        for (const row of rows) {
          expect(row.completedVerdictAppeal).toBeUndefined()
        }
      },
    )

    // The prosecution appealing regarding a defendant concerns them as much
    // as their own appeal does.
    it('carries the completed verdict appeal on the row of a defendant the prosecution appealed against', () => {
      const rows = inReviewRows(
        caseWith({
          id: 'verdict_appeal_id',
          appealCaseNumber: '555/2026',
          appealState: AppealCaseState.COMPLETED,
          appealEventLogs: [
            {
              defendantId: 'defendant_2',
              eventType: AppealEventType.APPEALED,
              userRole: UserRole.PROSECUTOR,
            },
          ],
        }),
      )

      expect(
        rows.map((row) => row.completedVerdictAppeal?.appealCaseNumber),
      ).toEqual([undefined, '555/2026'])
    })

    // A defendant still in review while a co-defendant's appeal is before the
    // court: the appeal has a number, and the row must not be labelled with it.
    // Nor may an appeal the court has confirmed but not yet completed - its
    // outcome is not out, and the number on the row would give that away.
    it.each([
      AppealCaseState.APPEALED,
      AppealCaseState.RECEIVED,
      AppealCaseState.READY_TO_COMPLETE,
      AppealCaseState.WITHDRAWN,
      undefined,
    ])(
      'shows no court of appeals number for an appeal in state %s',
      (appealState) => {
        const rows = inReviewRows(
          caseWith({
            id: 'verdict_appeal_id',
            appealCaseNumber: '555/2026',
            appealState,
          }),
        )

        expect(rows).toHaveLength(2)

        for (const row of rows) {
          expect(row.completedVerdictAppeal).toBeUndefined()
          expect(caseNumberCell(row)).toEqual(
            expect.objectContaining({
              strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
            }),
          )
        }
      },
    )

    // Type, service, prosecutor and deadline, in the order the list shows them.
    const appealAwareCells = (row: CaseTableRowCase) => {
      const value = (
        key:
          | 'rulingTypeAfterVerdictAppeal'
          | 'subpoenaServiceStateAfterVerdictAppeal'
          | 'indictmentReviewerAfterVerdictAppeal'
          | 'indictmentAppealDeadlineAfterVerdictAppeal',
      ) =>
        caseTableCellGenerators[key].generate(row, officeUser).value as
          | { text?: string; str?: string }
          | undefined

      return [
        value('rulingTypeAfterVerdictAppeal')?.text,
        value('subpoenaServiceStateAfterVerdictAppeal')?.text,
        value('indictmentReviewerAfterVerdictAppeal')?.str,
        value('indictmentAppealDeadlineAfterVerdictAppeal')?.str,
      ]
    }

    // The deadline is the appeal window counted from the date the court of
    // appeals recorded for its conclusion, not from the district court's.
    it.each([
      [AppealRulingType.VERDICT, 'Dómur'],
      [AppealRulingType.RULING, 'Úrskurður'],
    ])(
      'answers type, service, prosecutor and deadline from a completed verdict appeal concluded with %s',
      (appealRulingType, expectedType) => {
        const rows = inReviewRows(
          caseWith({
            id: 'verdict_appeal_id',
            appealCaseNumber: '555/2026',
            appealState: AppealCaseState.COMPLETED,
            appealRulingType,
            appealRulingDate: new Date('2026-11-02T12:00:00Z'),
            appealEventLogs: [
              {
                defendantId: 'defendant_1',
                eventType: AppealEventType.APPEALED,
                userRole: UserRole.DEFENDER,
              },
            ],
          }),
        )

        expect(rows).toHaveLength(2)

        expect(appealAwareCells(rows[0])).toEqual([
          expectedType,
          undefined,
          'Appeal Prosecutor',
          '30.11.2026',
        ])
        // A co-defendant who is not party to the appeal keeps everything of
        // their own district court verdict, which was ruled on long ago: its
        // type and service state, the reviewer who read it over and the
        // deadline counted from it.
        expect(appealAwareCells(rows[1])).toEqual([
          'Dómur',
          'Frestur liðinn',
          'District Reviewer',
          '30.3.2026',
        ])
      },
    )

    it('leaves the deadline empty for a completed verdict appeal without a recorded date', () => {
      const [row] = inReviewRows(
        caseWith({
          id: 'verdict_appeal_id',
          appealState: AppealCaseState.COMPLETED,
          appealRulingType: AppealRulingType.VERDICT,
          appealEventLogs: firstDefendantAppealed,
        }),
      )

      expect(appealAwareCells(row)[3]).toBeUndefined()
    })

    // Nobody arguing the appeal is not a reason to name the prosecutor who
    // read the district court verdict over: the row is not theirs.
    it('names no prosecutor for a completed verdict appeal without an appeal prosecutor', () => {
      const rows = inReviewRows(
        caseWith(
          {
            id: 'verdict_appeal_id',
            appealState: AppealCaseState.COMPLETED,
            appealRulingType: AppealRulingType.VERDICT,
            appealEventLogs: firstDefendantAppealed,
          },
          { appealProsecutor: undefined },
        ),
      )

      expect(rows).toHaveLength(2)

      expect(appealAwareCells(rows[0])[2]).toBeUndefined()
      // The co-defendant's row is still the district court reviewer's.
      expect(appealAwareCells(rows[1])[2]).toBe('District Reviewer')
    })

    // The appeal has everything a completed one has, bar the state: the
    // columns must go on answering for the district court round.
    it.each([AppealCaseState.READY_TO_COMPLETE, AppealCaseState.WITHDRAWN])(
      'answers from the district court round for an appeal in state %s',
      (appealState) => {
        const rows = inReviewRows(
          caseWith({
            id: 'verdict_appeal_id',
            appealCaseNumber: '555/2026',
            appealState,
            appealRulingType: AppealRulingType.RULING,
            appealRulingDate: new Date('2026-11-02T12:00:00Z'),
          }),
        )

        expect(rows).toHaveLength(2)

        for (const row of rows) {
          expect(appealAwareCells(row)).toEqual([
            'Dómur',
            'Frestur liðinn',
            'District Reviewer',
            '30.3.2026',
          ])
        }
      },
    )

    const appealedRows = (theCase: repository.Case) =>
      toDisplayCases(
        [theCase],
        caseTableWhereOptions[
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_APPEALED
        ](officeUser).displayCases,
      )

    // Number and progress, as the appealed list shows them.
    const appealedCells = (row: CaseTableRowCase) => [
      (
        caseTableCellGenerators.caseNumberUnderVerdictAppeal.generate(
          row,
          officeUser,
        ).value as { strList: string[] }
      ).strList[0],
      (
        caseTableCellGenerators.verdictAppealProgressUnderVerdictAppeal.generate(
          row,
          officeUser,
        ).value as { text?: string } | undefined
      )?.text,
    ]

    it.each([
      ['not sent', {}, '', 'Nýtt'],
      ['sent', { sentAppealSummonses: [{ id: 'summons' }] }, '', 'Sent'],
      ['received', { appealCaseNumber: '555/2026' }, '555/2026', 'Móttekið'],
      [
        'withdrawn',
        {
          appealState: AppealCaseState.WITHDRAWN,
          appealCaseNumber: '555/2026',
        },
        '555/2026',
        undefined,
      ],
    ])(
      'gives every defendant on the appealed list the number and progress of an appeal %s',
      (_, appeal, expectedNumber, expectedProgress) => {
        const rows = appealedRows(
          caseWith({
            id: 'verdict_appeal_id',
            appealState: AppealCaseState.APPEALED,
            ...appeal,
          }),
        )

        expect(rows.map((row) => row.defendants?.map((d) => d.id))).toEqual([
          ['defendant_1'],
          ['defendant_2'],
        ])

        for (const row of rows) {
          expect(appealedCells(row)).toEqual([expectedNumber, expectedProgress])
          // The row is about the case, not the appeal - see above.
          expect(row.appeal).toBeUndefined()
        }
      },
    )

    // A fine appealed as a ruling, or a verdict appealed before appeal cases
    // were kept: there is no verdict appeal to follow, and "Nýtt" would claim
    // one is waiting to be sent.
    it('shows no number and no progress on the appealed list for a case without a verdict appeal', () => {
      const rows = appealedRows(
        caseWith(undefined, {
          indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
        }),
      )

      expect(rows).toHaveLength(2)

      for (const row of rows) {
        expect(appealedCells(row)).toEqual(['', undefined])
      }
    })

    // The ruling appeal of a fine is the case-level appeal. Its number was on
    // the list before the verdict appeal was, and stays.
    it('keeps the number of a case-level appeal on the appealed list, with no progress', () => {
      const rows = appealedRows(
        caseWith(undefined, {
          indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
          appealCase: { id: 'ruling_appeal_id', appealCaseNumber: '123/2026' },
        }),
      )

      expect(rows).toHaveLength(2)

      for (const row of rows) {
        expect(appealedCells(row)).toEqual(['123/2026', undefined])
      }
    })

    it('answers from the district court round for a case without a verdict appeal', () => {
      const rows = inReviewRows(caseWith())

      expect(rows).toHaveLength(2)

      for (const row of rows) {
        expect(caseNumberCell(row)).toEqual(
          expect.objectContaining({
            strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
          }),
        )
        expect(appealAwareCells(row)).toEqual([
          'Dómur',
          'Frestur liðinn',
          'District Reviewer',
          '30.3.2026',
        ])
      }
    })
  })
})
