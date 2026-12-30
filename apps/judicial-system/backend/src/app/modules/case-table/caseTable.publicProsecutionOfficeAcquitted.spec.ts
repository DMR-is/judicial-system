import type { User } from '@judicial/judicial-system/types'
import {
  AppealCaseState,
  AppealEventType,
  CaseTableType,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system/types'

import * as repository from '../repository'
import { captureSql, initCaseTableModels } from './caseTable.sqlProbe'
import { toDisplayCases } from './caseTable.types'
import { getGlobalIncludes } from './caseTable.utils'
import { caseTableWhereOptions } from './caseTable.whereOptions'

/**
 * The public prosecution office's list of acquittals reads the record on the
 * verdict that counts for each defendant: the district court verdict, or the
 * court of appeals verdict once the verdict appeal is completed and the
 * defendant is party to it. Either acquittal is listed once the public
 * prosecution has accepted it, by the decision of its own round. Membership is
 * decided in SQL, so it is asserted on the SQL.
 */
describe('public prosecution office list of acquittals', () => {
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

  const membershipSql = async () => {
    const whereOptions =
      caseTableWhereOptions[
        CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_ACQUITTED
      ](officeUser)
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

  const appealVerdictInEffect = `EXISTS ( SELECT 1 FROM "appeal_case" ac JOIN "appeal_event_log" appealed ON appealed."appeal_case_id" = ac."id" WHERE ac."case_id" = "defendants"."case_id" AND ac."appeal_type" = 'VERDICT' AND ac."appeal_state" = 'COMPLETED' AND appealed."defendant_id" = "defendants"."id" AND appealed."event_type" = 'APPEALED' AND NOT EXISTS ( SELECT 1 FROM "appeal_event_log" later WHERE later."appeal_case_id" = ac."id" AND later."defendant_id" = appealed."defendant_id" AND later."event_type" IN ('APPEALED', 'APPEAL_WITHDRAWN') AND (later."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) = (appealed."user_role" IN ('PROSECUTOR', 'PROSECUTOR_REPRESENTATIVE')) AND ( later."created" > appealed."created" OR ( later."created" = appealed."created" AND later."event_type" = 'APPEAL_WITHDRAWN' ) ) ) )`

  const districtAcquittal = `EXISTS ( SELECT 1 FROM verdict WHERE verdict.defendant_id = defendants.id AND verdict.is_acquitted_by_public_prosecution_office = TRUE AND verdict.appeal_date IS NULL AND verdict.created = ( SELECT MAX(v2.created) FROM verdict v2 WHERE v2.defendant_id = defendants.id ) )`

  const appealAcquittal = `EXISTS ( SELECT 1 FROM appeal_verdict WHERE appeal_verdict.defendant_id = defendants.id AND appeal_verdict.is_acquitted_by_public_prosecution_office = TRUE )`

  const appealedToSupremeCourt = `EXISTS ( SELECT 1 FROM appeal_verdict WHERE appeal_verdict.defendant_id = "defendants".id AND appeal_verdict.appeal_date IS NOT NULL )`

  it('keeps out defendants closed without enforcement', async () => {
    expect(await membershipSql()).toContain(
      '"defendants"."is_closed_without_enforcement" IS NOT true',
    )
  })

  it('reads the district court acquittal while the court of appeals verdict does not count', async () => {
    expect(await membershipSql()).toContain(
      `(("defendants"."indictment_review_decision" = 'ACCEPT' AND ${districtAcquittal} AND NOT ${appealVerdictInEffect} )`,
    )
  })

  // The court of appeals acquittal waits for its decision as the district
  // court acquittal waits for the reviewer's: until the prosecutor who argued
  // the appeal accepts the verdict the defendant is in review only. That the
  // court of appeals verdict counts is asked beside the decision, as wherever
  // that decision is read - a completed appeal can be reopened - and again
  // beside the acquittal, which the reviewed list negates on its own. One that
  // has been appealed to the supreme court is in that list instead.
  it('reads the court of appeals acquittal once that verdict counts and is accepted', async () => {
    expect(await membershipSql()).toContain(
      `OR (( ${appealVerdictInEffect} AND "defendants"."appeal_verdict_review_decision" = 'ACCEPT') AND ( ${appealVerdictInEffect} AND ${appealAcquittal}) AND NOT ${appealedToSupremeCourt}))`,
    )
  })

  // One decision column is read for the court of appeals verdict, and only
  // for ACCEPT: an undecided defendant, and one the public prosecution asks
  // for leave to appeal, are in no branch of this list on that verdict.
  it('lists no court of appeals acquittal that is undecided or to be appealed', async () => {
    const sql = await membershipSql()

    expect(sql.split('"appeal_verdict_review_decision"')).toHaveLength(2)
    expect(sql).not.toContain('REQUEST_LEAVE_TO_APPEAL')
  })

  it('still asks for a reviewer at the case level', async () => {
    expect(await membershipSql()).toContain(
      '"Case"."indictment_reviewer_id" IS NOT NULL',
    )
  })

  // The tag column reads the verdict that counts from the row, so the rows of
  // this list have to carry a completed verdict appeal like the review list's:
  // on the row of a defendant the appeal concerned, and on no other.
  describe('rows', () => {
    const rowsOf = (verdictAppealCase: Record<string, unknown>) => {
      const json = {
        id: 'case_id',
        defendants: [{ id: 'defendant_1', eventLogs: [] }],
        verdictAppealCase,
      }

      return toDisplayCases(
        [{ ...json, toJSON: () => json } as unknown as repository.Case],
        caseTableWhereOptions[
          CaseTableType.PUBLIC_PROSECUTION_OFFICE_INDICTMENTS_ACQUITTED
        ](officeUser).displayCases,
      )
    }

    it('carries a completed verdict appeal that concerned the defendant', () => {
      const appeal = {
        appealState: AppealCaseState.COMPLETED,
        appealEventLogs: [
          {
            defendantId: 'defendant_1',
            eventType: AppealEventType.APPEALED,
            userRole: UserRole.DEFENDER,
          },
        ],
      }

      expect(rowsOf(appeal)[0].completedVerdictAppeal).toBe(appeal)
    })

    // Acquitted by the district court, with a co-defendant who appealed: the
    // row answers from the district court verdict.
    it('carries no completed verdict appeal that did not concern the defendant', () => {
      expect(
        rowsOf({
          appealState: AppealCaseState.COMPLETED,
          appealEventLogs: [
            {
              defendantId: 'defendant_2',
              eventType: AppealEventType.APPEALED,
              userRole: UserRole.DEFENDER,
            },
          ],
        })[0].completedVerdictAppeal,
      ).toBeUndefined()
    })

    it('carries no verdict appeal that is not completed', () => {
      expect(
        rowsOf({ appealState: AppealCaseState.RECEIVED })[0]
          .completedVerdictAppeal,
      ).toBeUndefined()
    })
  })
})
