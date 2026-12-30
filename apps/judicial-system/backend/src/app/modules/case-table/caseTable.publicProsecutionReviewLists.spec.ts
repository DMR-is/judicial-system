import type { User } from '@judicial/judicial-system/types'
import {
  AppealCaseState,
  caseTables,
  CaseTableType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system/types'

import * as repository from '../repository'
import { caseTableCellGenerators } from './caseTable.cellGenerators'
import { captureSql, initCaseTableModels } from './caseTable.sqlProbe'
import { toDisplayCases } from './caseTable.types'
import { getGlobalIncludes } from './caseTable.utils'
import { caseTableWhereOptions } from './caseTable.whereOptions'

/**
 * The two lists of a public prosecution prosecutor's own review work.
 *
 * A case can be theirs to review twice: the district court verdict, if it was
 * assigned to them, and the court of appeals verdict, if they argued the
 * appeal - from the moment the court completes it. Which list a case is in is
 * decided in SQL the where options only hint at, so that is asserted on the
 * SQL.
 */
describe('public prosecution review lists', () => {
  const user = {
    id: 'public_prosecutor_id',
    role: UserRole.PROSECUTOR,
    institution: {
      id: 'public_prosecutors_office_id',
      type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
    },
  } as User

  beforeAll(initCaseTableModels)

  // The raw literals carry their own indentation and comments, so whitespace
  // is collapsed before matching across a clause boundary.
  const membershipSql = async (tableType: CaseTableType) => {
    const whereOptions = caseTableWhereOptions[tableType](user)
    const [include, order] = getGlobalIncludes(
      whereOptions.includes ?? {},
      user,
    )

    return (
      await captureSql(() =>
        repository.Case.findAll({
          attributes: ['id'],
          include,
          where: whereOptions.where,
          order,
        }),
      )
    ).replace(/\s+/g, ' ')
  }

  // What the list adds to the access options, which end with the decisions the
  // lists are open to.
  const ownTerms = (sql: string) => {
    const marker = `"Case"."indictment_ruling_decision" IN ('FINE', 'RULING')) AND `
    const start = sql.indexOf(marker)

    expect(start).toBeGreaterThan(-1)

    // Without the paren that closes the where clause and the semicolon.
    return sql.slice(start + marker.length, -2)
  }

  // Each claim on the case checks that its column is set before comparing it
  // with the user. The reviewed list negates these terms, and a comparison
  // with a null column is null, which stays null when negated and drops the
  // row: a case whose appeal never had a prosecutor assigned would vanish from
  // its reviewer's lists. Pinned here because nothing else would notice.
  const isReviewer = `("Case"."indictment_reviewer_id" IS NOT NULL AND "Case"."indictment_reviewer_id" = 'public_prosecutor_id')`
  const completed = `EXISTS ( SELECT 1 FROM "appeal_case" ac WHERE ac."case_id" = "Case"."id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' )`
  const isReturned = `("Case"."appeal_prosecutor_id" IS NOT NULL AND "Case"."appeal_prosecutor_id" = 'public_prosecutor_id' AND ${completed} )`
  // The court of appeals verdict is the one that counts for a defendant: the
  // verdict appeal is completed and the defendant stands as an appellant of
  // it, on either side.
  const appealVerdictInEffect = `EXISTS ( SELECT 1 FROM "appeal_case" ac JOIN "appeal_event_log" appealed ON appealed."appeal_case_id" = ac."id" WHERE ac."case_id" = defendant."case_id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' AND appealed."defendant_id" = defendant."id" AND appealed."event_type" = 'APPEALED' AND NOT EXISTS ( SELECT 1 FROM "appeal_event_log" later WHERE later."appeal_case_id" = ac."id" AND later."defendant_id" = appealed."defendant_id" AND later."event_type" IN ('APPEALED', 'APPEAL_WITHDRAWN') AND (later."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) = (appealed."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) AND ( later."created" > appealed."created" OR ( later."created" = appealed."created" AND later."event_type" = 'APPEAL_WITHDRAWN' ) ) ) )`
  // A defendant who received a verdict: the indictment was neither cancelled
  // nor dismissed for them. The comment is part of the SQL.
  const receivedVerdict = `-- Defendants whose indictment was cancelled or dismissed (completed for -- some) never receive a review decision, so they must not keep a case -- in review. AND NOT EXISTS ( SELECT 1 FROM defendant_event_log WHERE defendant_event_log.defendant_id = defendant.id AND defendant_event_log.event_type IN ( 'INDICTMENT_CANCELLED', 'INDICTMENT_DISMISSED' ) )`
  // The case has a defendant undecided in a round. Each defendant is in one
  // round only, that of the verdict that counts for them: the district court
  // round asks for a defendant the court of appeals verdict does not count
  // for, and the court of appeals round for one it does.
  //
  // So a completed verdict appeal ends the district court round for the
  // defendants it concerned, also for one it left undecided - the defence can
  // appeal before the reviewer has decided, and the decision is locked once
  // the court of appeals has the appeal, so the case would otherwise sit on
  // its reviewer's review list for good. A co-defendant who neither appealed
  // nor was appealed against is still the reviewer's to decide on, and keeps
  // the case there until they have. And the prosecutor who argued the appeal
  // is not kept waiting for a decision on a co-defendant with no court of
  // appeals verdict to decide on.
  const undecided = (round: 'DISTRICT_COURT' | 'COURT_OF_APPEALS') =>
    round === 'DISTRICT_COURT'
      ? `EXISTS ( SELECT 1 FROM defendant WHERE defendant.case_id = "Case".id AND defendant.indictment_review_decision IS NULL AND NOT ${appealVerdictInEffect} ${receivedVerdict} )`
      : `EXISTS ( SELECT 1 FROM defendant WHERE defendant.case_id = "Case".id AND defendant.appeal_verdict_review_decision IS NULL AND ${appealVerdictInEffect} ${receivedVerdict} )`

  // The lists hold cases, so one undecided defendant puts the case in review
  // and it takes every defendant decided on to finish it. Asserted to the
  // letter: these are the whole of each list's own terms, so a third way in -
  // one that named nobody would put another prosecutor's appealed case into
  // this user's review work - cannot hide behind them.
  const inReview = `((${isReviewer} AND ${undecided(
    'DISTRICT_COURT',
  )} ) OR (${isReturned} AND ${undecided('COURT_OF_APPEALS')} ))`

  describe('the review list', () => {
    it('has two ways in, each naming this user and the verdict they have yet to decide on', async () => {
      expect(
        ownTerms(
          await membershipSql(
            CaseTableType.PUBLIC_PROSECUTION_INDICTMENTS_IN_REVIEW,
          ),
        ),
      ).toBe(inReview)
    })

    // The court's confirmation is not its release: the outcome is not out
    // until the appeal is completed, and the list would give it away.
    it('does not return a case before the court of appeals has completed the appeal', async () => {
      const sql = await membershipSql(
        CaseTableType.PUBLIC_PROSECUTION_INDICTMENTS_IN_REVIEW,
      )

      expect(sql).not.toContain('READY_TO_COMPLETE')
      // Asked three times: of the defendants in each round, and to return
      // the case to the prosecutor who argued the appeal.
      expect(sql.split(`ac."appeal_state" = 'COMPLETED'`)).toHaveLength(4)
    })
  })

  describe('the reviewed list', () => {
    // The same two questions, negated: no defendant left undecided in the
    // round. A completed verdict appeal finishes the district court review of
    // the defendants it concerned, also of one it left undecided.
    //
    // The reviewer of the district court verdict who goes on to argue the
    // appeal has finished one review and has the other waiting. The case is
    // on the review list then, and must not be here as well - so the list
    // excludes exactly what the review list admits.
    it('has two ways in, each naming this user and the verdict they have decided on, and excludes what the review list admits', async () => {
      expect(
        ownTerms(
          await membershipSql(
            CaseTableType.PUBLIC_PROSECUTION_INDICTMENTS_REVIEWED,
          ),
        ),
      ).toBe(
        `((${isReviewer} AND NOT ${undecided(
          'DISTRICT_COURT',
        )} ) OR (${isReturned} AND NOT ${undecided(
          'COURT_OF_APPEALS',
        )} )) AND NOT (${inReview})`,
      )
    })
  })

  describe('rows', () => {
    const caseWith = (verdictAppealCase?: Record<string, unknown>) => {
      const json = {
        id: 'case_id',
        courtCaseNumber: 'S-222/2021',
        policeCaseNumbers: ['007-2020-56798'],
        court: { name: 'Héraðsdómur Reykjavíkur' },
        defendants: [{ id: 'defendant_1' }, { id: 'defendant_2' }],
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

    const caseNumbers = (tableType: CaseTableType, theCase: repository.Case) =>
      toDisplayCases(
        [theCase],
        caseTableWhereOptions[tableType](user).displayCases,
      ).map(
        (row) =>
          caseTableCellGenerators[caseTables[tableType].columnKeys[0]].generate(
            row,
            user,
          ).value,
      )

    const lists = [
      CaseTableType.PUBLIC_PROSECUTION_INDICTMENTS_IN_REVIEW,
      CaseTableType.PUBLIC_PROSECUTION_INDICTMENTS_REVIEWED,
    ]

    // One row for the case, not one per defendant as on the office's lists.
    it.each(lists)(
      'labels a case come back from the court of appeals with that court’s number on %s',
      (tableType) => {
        expect(
          caseNumbers(
            tableType,
            caseWith({
              id: 'verdict_appeal_id',
              appealCaseNumber: '555/2026',
              appealState: AppealCaseState.COMPLETED,
            }),
          ),
        ).toEqual([
          expect.objectContaining({
            strList: ['555/2026', 'HDR: S-222/2021', '007-2020-56798'],
          }),
        ])
      },
    )

    // The reviewed list holds the district court review of a case that is now
    // before the court of appeals. The appeal has a number, and the row must
    // not be labelled with it before the outcome is out.
    it.each(
      lists.flatMap((tableType) =>
        [
          AppealCaseState.APPEALED,
          AppealCaseState.RECEIVED,
          AppealCaseState.READY_TO_COMPLETE,
          AppealCaseState.WITHDRAWN,
          undefined,
        ].map((appealState) => [tableType, appealState] as const),
      ),
    )(
      'shows no court of appeals number on %s for an appeal in state %s',
      (tableType, appealState) => {
        expect(
          caseNumbers(
            tableType,
            caseWith({
              id: 'verdict_appeal_id',
              appealCaseNumber: '555/2026',
              appealState,
            }),
          ),
        ).toEqual([
          expect.objectContaining({
            strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
          }),
        ])
      },
    )

    it.each(lists)(
      'shows no court of appeals number on %s for a case without a verdict appeal',
      (tableType) => {
        expect(caseNumbers(tableType, caseWith())).toEqual([
          expect.objectContaining({
            strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
          }),
        ])
      },
    )
  })
})
