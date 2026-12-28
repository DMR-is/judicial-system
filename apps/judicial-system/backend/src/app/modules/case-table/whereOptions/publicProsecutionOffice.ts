import { literal, Op } from 'sequelize'

import {
  AppealVerdictReviewDecision,
  CaseIndictmentRulingDecision,
  IndictmentCaseReviewDecision,
  isSuccessfulVerdictServiceStatus,
  ServiceRequirement,
  VERDICT_APPEAL_WINDOW_DAYS,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import {
  CaseWhereOptions,
  expandCasesWithDefendants,
  expandCasesWithDefendantsOnVerdictInEffect,
  expandCasesWithDefendantsUnderVerdictAppeal,
} from '../caseTable.types'
import { publicProsecutionOfficeIndictmentsAccessWhereOptions } from './access'
import {
  buildAppealVerdictInEffectCondition,
  buildHasCompletedVerdictAppealCondition,
} from './conditions'

// Public prosecution office indictments

// The appeal window runs until midnight at the end of its last day, counted
// from the day the verdict was served (see getIndictmentAppealDeadline). A date
// is therefore still on deadline while it is at or after this cutoff, and past
// it once it is before - which keeps these lists in step with the deadline the
// case itself reports, whether or not the date carries a time of day.
// The day boundary is pinned to UTC rather than left to the database session
// time zone, so that it matches the deadline computed in Node - which also runs
// in UTC, the time zone Iceland is in all year round.
const APPEAL_WINDOW_CUTOFF = `((date_trunc('day', NOW() AT TIME ZONE 'UTC') - INTERVAL '${VERDICT_APPEAL_WINDOW_DAYS} days') AT TIME ZONE 'UTC')`

// A defendant come back from the court of appeals, by where the public
// prosecution stands on that court's verdict: null while the prosecutor who
// argued the appeal has yet to decide. Only a defendant the appeal concerns
// comes back - see buildAppealVerdictInEffectCondition. A co-defendant who
// neither appealed nor was appealed against has no court of appeals verdict,
// and stays on the lists the district court verdict puts them on.
//
// The court completing the verdict appeal is part of that condition, and is
// asked every time though the decision cannot be taken before it: a completed
// appeal can be reopened, and the decision then describes a verdict that is
// no longer out.
const afterVerdictAppeal = (decision: AppealVerdictReviewDecision | null) => ({
  [Op.and]: [
    buildAppealVerdictInEffectCondition(true),
    { appeal_verdict_review_decision: decision },
  ],
})

// The court of appeals verdict is the one that counts for this defendant - see
// buildAppealVerdictInEffectCondition - and it is recorded as an acquittal.
// One condition for the two lists it moves a defendant between, so that the
// reviewed list lets go of exactly the defendants the list of acquittals
// takes. A co-defendant the appeal did not concern is never one of them: the
// district court verdict still counts for them, with its own record.
const courtOfAppealsVerdictIsAcquittal = {
  [Op.and]: [
    buildAppealVerdictInEffectCondition(true),
    literal(`EXISTS (
      SELECT 1
      FROM appeal_verdict
      WHERE appeal_verdict.defendant_id = defendants.id
        AND appeal_verdict.is_acquitted_by_public_prosecution_office = TRUE
    )`),
  ],
}

// The office has marked the court of appeals verdict on this defendant as
// appealed to the supreme court. The defendant is then in the supreme court
// list, and not in the lists that ask what is to be done about the court of
// appeals verdict. Whether that verdict is in effect is asked beside this
// wherever it is read: the mark stays on the record if a completed appeal is
// reopened.
//
// The negation is written into the literal, as in ./conditions: Sequelize
// drops an Op.not that is put around a bare literal, without a word.
const buildAppealedToSupremeCourtCondition = (isAppealed: boolean) =>
  literal(`${isAppealed ? '' : 'NOT '}EXISTS (
  SELECT 1
  FROM appeal_verdict
  WHERE appeal_verdict.defendant_id = "defendants".id
    AND appeal_verdict.appeal_date IS NOT NULL
)`)

// The public prosecution has accepted the court of appeals verdict, it is not
// an acquittal and it has not been appealed to the supreme court: what is left
// is to enforce it, once its appeal window has closed. The reviewed list holds
// such a defendant while the window is open and the list of expired appeal
// periods from then on.
const courtOfAppealsVerdictAwaitsEnforcement = {
  [Op.and]: [
    afterVerdictAppeal(AppealVerdictReviewDecision.ACCEPT),
    { [Op.not]: courtOfAppealsVerdictIsAcquittal },
    buildAppealedToSupremeCourtCondition(false),
  ],
}

const successfulVerdictServiceStatusList = Object.values(VerdictServiceStatus)
  .filter(isSuccessfulVerdictServiceStatus)
  .map((status) => `'${status}'`)
  .join(', ')

const notServedRequirementList = `'${ServiceRequirement.NOT_REQUIRED}', '${ServiceRequirement.NOT_APPLICABLE}'`
const servedRequirement = `'${ServiceRequirement.REQUIRED}'`

// The appeal window of the court of appeals verdict has closed for this
// defendant. The district court rule with the same window, read off the
// record of the court of appeals verdict:
// - a verdict that is to be served closes its window that long after it was
//   served. Served is what isCourtOfAppealsVerdictServed says of it on the
//   web: a service date with a service status that is a successful one. A
//   failed attempt carries a date too, and closes nothing;
// - a verdict that is not served - it needs no service, or the defendant was
//   there when it was given - closes it that long after the date the court of
//   appeals recorded for its conclusion. In the district court round a
//   defendant who was there has the verdict date written as the service date,
//   and the window runs from that; nothing writes a service date on a court
//   of appeals verdict but its service, so the verdict date is read where it
//   is kept.
// Only a service decision the office has confirmed counts. A draft can still
// be changed, and with it which of the two dates the window runs from.
//
// False for everything else - no record, no confirmed decision, not served,
// no date - so that a defendant stays in the reviewed list until the record
// says the window has closed. One condition for the two lists it moves a
// defendant between, so that the reviewed list lets go of exactly the
// defendants the list of expired appeal periods takes.
//
// What the defendant said of appealing is not asked, as in the district court
// round. A defendant has one appeal verdict at most - the table allows no
// second - so there is no latest one to pick.
//
// The negation is written into the literal, as in ./conditions: Sequelize
// drops an Op.not that is put around a bare literal, without a word.
const buildCourtOfAppealsVerdictAppealWindowHasClosedCondition = (
  hasClosed: boolean,
) =>
  literal(`${hasClosed ? '' : 'NOT '}EXISTS (
  SELECT 1
  FROM appeal_verdict
  JOIN "appeal_case" ac ON ac."id" = appeal_verdict.appeal_case_id
  WHERE appeal_verdict.defendant_id = "defendants".id
    AND appeal_verdict.service_decision_confirmed_date IS NOT NULL
    AND (
      (
        appeal_verdict.service_requirement IN (${notServedRequirementList})
        AND ac."appeal_ruling_date" < ${APPEAL_WINDOW_CUTOFF}
      )
      OR (
        appeal_verdict.service_requirement = ${servedRequirement}
        AND appeal_verdict.service_status IN (${successfulVerdictServiceStatusList})
        AND appeal_verdict.service_date < ${APPEAL_WINDOW_CUTOFF}
      )
    )
)`)

export const publicProsecutionOfficeIndictmentsNewWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: { is_closed_without_enforcement: { [Op.not]: true } },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: null },
      ],
    },
    displayCases: expandCasesWithDefendants,
  })

// Two kinds of row are in review. A district court verdict is, for each
// defendant the assigned reviewer has not yet decided on. And a court of
// appeals verdict is from the moment the court completes the verdict appeal.
// It never passes through the list of new cases: every case is assigned a
// reviewer when it comes from the district court, before it can go to the
// court of appeals, so the reviewer condition already holds when it returns.
//
// A completed verdict appeal brings back the defendants it concerned, and
// only those: the prosecutor who argued the appeal decides on the court of
// appeals verdict for each of them, and a defendant stays here until they
// have.
//
// For those defendants the completed appeal also ends the district court
// round. A defendant can reach it with no decision on the district court
// verdict - the defence can appeal before the reviewer decides, and the
// decision is locked once the court of appeals has the appeal - and would
// otherwise stay here for good, whatever is decided on the court of appeals
// verdict. A co-defendant the appeal did not concern is still in the district
// court round, and stays here until the reviewer has decided.
export const publicProsecutionOfficeIndictmentsInReviewWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.or]: [
            {
              [Op.and]: [
                {
                  indictment_review_decision: null,
                  is_closed_without_enforcement: { [Op.not]: true },
                },
                buildAppealVerdictInEffectCondition(false),
              ],
            },
            afterVerdictAppeal(null),
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

// The district court verdict stands for this defendant - the reviewer accepted
// it and the defendant has not appealed it or asked for leave to - and its
// appeal window is still open.
//
// A completed verdict appeal does not end this. It brings back only the
// defendants it concerned, and none of those is here: the appeal the
// prosecution decided on, or the appeal date the defendant's own appeal left
// on the verdict, keeps them out. A co-defendant goes on as if the case had
// never been appealed.
const districtCourtVerdictIsWithinAppealWindow = {
  [Op.and]: [
    { indictment_review_decision: IndictmentCaseReviewDecision.ACCEPT },
    {
      '$Case.indictment_ruling_decision$': CaseIndictmentRulingDecision.RULING,
      [Op.or]: [
        {
          [Op.and]: [
            {
              '$Case.ruling_date$': {
                [Op.gte]: literal(APPEAL_WINDOW_CUTOFF),
              },
            },
            literal(`
              EXISTS (
                SELECT 1
                FROM verdict
                WHERE verdict.defendant_id = "defendants".id
                  AND verdict.service_requirement = '${ServiceRequirement.NOT_REQUIRED}'
                  AND verdict.is_acquitted_by_public_prosecution_office IS NOT TRUE
                  AND verdict.defendant_has_requested_appeal IS NOT TRUE
                  AND verdict.appeal_date IS NULL
                  AND verdict.created = (
                    SELECT MAX(v2.created)
                    FROM verdict v2
                    WHERE v2.defendant_id = "defendants".id
                  )
              )`),
          ],
        },
        literal(`
          EXISTS (
            SELECT 1
            FROM verdict
            WHERE verdict.defendant_id = "defendants".id
              AND verdict.service_requirement IN ('${ServiceRequirement.REQUIRED}', '${ServiceRequirement.NOT_APPLICABLE}')
              AND verdict.is_acquitted_by_public_prosecution_office IS NOT TRUE
              AND verdict.defendant_has_requested_appeal IS NOT TRUE
              AND verdict.appeal_date IS NULL
              AND (verdict.service_date IS NULL OR verdict.service_date >= ${APPEAL_WINDOW_CUTOFF})
              AND verdict.created = (
                SELECT MAX(v2.created)
                FROM verdict v2
                WHERE v2.defendant_id = "defendants".id
              )
          )`),
      ],
    },
  ],
}

// Reviewed and waiting for an appeal window to close: that of the district
// court verdict, or that of a court of appeals verdict the public prosecution
// has accepted. Once it has closed the defendant is in the list of expired
// appeal periods instead.
//
// An accepted acquittal waits for none of that, on either verdict: it is in
// the list of acquittals instead. The district court rule keeps it out inside
// its verdict conditions, the court of appeals rule beside the decision.
//
// The court of appeals rule applies to the defendants the appeal concerned
// only, and the district court rule to everyone else, so no defendant is
// judged by a verdict that is not theirs.
export const publicProsecutionOfficeIndictmentsReviewedWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_sent_to_prison_admin: { [Op.not]: true } },
            { is_closed_without_enforcement: { [Op.not]: true } },
            {
              [Op.or]: [
                {
                  [Op.and]: [
                    courtOfAppealsVerdictAwaitsEnforcement,
                    buildCourtOfAppealsVerdictAppealWindowHasClosedCondition(
                      false,
                    ),
                  ],
                },
                districtCourtVerdictIsWithinAppealWindow,
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

// The district court verdict stands for this defendant, as in
// districtCourtVerdictIsWithinAppealWindow, and its appeal window has closed.
// A fine is listed at once, as it always was.
const districtCourtVerdictAppealWindowHasClosed = {
  [Op.and]: [
    { indictment_review_decision: IndictmentCaseReviewDecision.ACCEPT },
    {
      [Op.or]: [
        {
          '$Case.indictment_ruling_decision$':
            CaseIndictmentRulingDecision.FINE,
        },
        {
          [Op.and]: [
            {
              '$Case.ruling_date$': {
                [Op.lt]: literal(APPEAL_WINDOW_CUTOFF),
              },
            },
            literal(`
            EXISTS (
              SELECT 1
              FROM verdict
              WHERE verdict.defendant_id = "defendants".id
                AND verdict.service_requirement = '${ServiceRequirement.NOT_REQUIRED}'
                AND verdict.is_acquitted_by_public_prosecution_office IS NOT TRUE
                AND verdict.defendant_has_requested_appeal IS NOT TRUE
                AND verdict.appeal_date IS NULL
                AND verdict.created = (
                  SELECT MAX(v2.created)
                  FROM verdict v2
                  WHERE v2.defendant_id = "defendants".id
                )
            )`),
          ],
        },
        literal(`
        EXISTS (
          SELECT 1
          FROM verdict
          WHERE verdict.defendant_id = "defendants".id
            AND verdict.service_requirement IN ('${ServiceRequirement.REQUIRED}', '${ServiceRequirement.NOT_APPLICABLE}')
            AND verdict.is_acquitted_by_public_prosecution_office IS NOT TRUE
            AND verdict.defendant_has_requested_appeal IS NOT TRUE
            AND verdict.appeal_date IS NULL
            AND verdict.service_date < ${APPEAL_WINDOW_CUTOFF}
            AND verdict.created = (
              SELECT MAX(v2.created)
              FROM verdict v2
              WHERE v2.defendant_id = "defendants".id
            )
        )`),
      ],
    },
  ],
}

// The appeal window has closed and the verdict is waiting to be enforced: the
// district court verdict, or a court of appeals verdict the public prosecution
// has accepted. The latter with no accepted district court review to go by -
// that review may have been to appeal, or never made - so the two are
// alternatives, and what applies to both stays outside the choice.
export const publicProsecutionOfficeIndictmentsAppealPeriodExpiredWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_sent_to_prison_admin: { [Op.not]: true } },
            { is_closed_without_enforcement: { [Op.not]: true } },
            {
              [Op.or]: [
                {
                  [Op.and]: [
                    courtOfAppealsVerdictAwaitsEnforcement,
                    buildCourtOfAppealsVerdictAppealWindowHasClosedCondition(
                      true,
                    ),
                  ],
                },
                districtCourtVerdictAppealWindowHasClosed,
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        {
          indictment_reviewer_id: { [Op.not]: null },
          indictment_ruling_decision: [
            CaseIndictmentRulingDecision.RULING,
            CaseIndictmentRulingDecision.FINE,
          ],
        },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

// Sent for enforcement, on either verdict. The district court verdict is sent
// once the reviewer has accepted it. A court of appeals verdict is sent with
// no such decision on record: the district court review of a defendant who
// went to the court of appeals may have been to appeal, or never made - the
// defence can appeal before the reviewer decides. The completed verdict appeal
// stands in for it, so that a defendant sent after it does not drop off every
// list of the office - the reviewed list lets go of anyone sent.
//
// The completed appeal is asked of the case here, not of the defendant, unlike
// on the lists a completed appeal brings a defendant back to. This list brings
// nobody anywhere: a defendant is on it because they were sent, and a
// co-defendant the appeal did not concern who has been sent belongs here as
// much as the others - the office can send a served verdict before the
// reviewer has decided on it. It is also the rule of the prison admin's lists
// (see ./prisonAdmin), so that a defendant the prison admin has is one the
// office lists as sent.
export const publicProsecutionOfficeIndictmentsSentToPrisonAdminWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_sent_to_prison_admin: true },
            {
              [Op.or]: [
                {
                  indictment_review_decision:
                    IndictmentCaseReviewDecision.ACCEPT,
                },
                buildHasCompletedVerdictAppealCondition(true),
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

export const publicProsecutionOfficeIndictmentsAppealedWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_closed_without_enforcement: { [Op.not]: true } },
            {
              [Op.or]: [
                {
                  indictment_review_decision:
                    IndictmentCaseReviewDecision.APPEAL,
                },
                literal(`EXISTS (
                  SELECT 1
                  FROM verdict
                  WHERE verdict.defendant_id = "defendants".id
                    AND verdict.appeal_date IS NOT NULL
                    AND verdict.created = (
                      SELECT MAX(v2.created)
                      FROM verdict v2
                      WHERE v2.defendant_id = "defendants".id
                    )
                )`),
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
        // Once the court of appeals has completed the appeal the case is no
        // longer under appeal - it is back in review. A completed appeal case
        // may re-appear on this list once it has been reviewed; that is not
        // implemented yet.
        buildHasCompletedVerdictAppealCondition(false),
      ],
    },
    displayCases: expandCasesWithDefendantsUnderVerdictAppeal,
  })

// A defendant is in the list when the verdict that counts for them is recorded
// as an acquittal: the district court verdict, unless the court of appeals
// verdict has taken its place - see buildAppealVerdictInEffectCondition. Once
// it has, only the court of appeals verdict's record is read, so an acquittal
// recorded on the district court verdict before the appeal no longer counts.
//
// Either way the acquittal has to be accepted first, by the decision of its
// own round. Until the prosecutor who argued the appeal has decided on the
// court of appeals verdict the defendant is in review only, and one the
// public prosecution asks for leave to appeal is in the leave to appeal list
// only. An acquittal appealed to the supreme court is in the supreme court
// list instead.
export const publicProsecutionOfficeIndictmentsAcquittedWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          is_closed_without_enforcement: { [Op.not]: true },
          [Op.or]: [
            {
              [Op.and]: [
                {
                  indictment_review_decision:
                    IndictmentCaseReviewDecision.ACCEPT,
                },
                literal(`EXISTS (
                  SELECT 1
                  FROM verdict
                  WHERE verdict.defendant_id = defendants.id
                    AND verdict.is_acquitted_by_public_prosecution_office = TRUE
                    AND verdict.appeal_date IS NULL
                    AND verdict.created = (
                        SELECT MAX(v2.created)
                        FROM verdict v2
                        WHERE v2.defendant_id = defendants.id
                    )
                )`),
                buildAppealVerdictInEffectCondition(false),
              ],
            },
            {
              [Op.and]: [
                afterVerdictAppeal(AppealVerdictReviewDecision.ACCEPT),
                courtOfAppealsVerdictIsAcquittal,
                buildAppealedToSupremeCourtCondition(false),
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

export const publicProsecutionOfficeIndictmentsClosedWithoutEnforcementWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: { is_closed_without_enforcement: true },
      },
    },
    where: publicProsecutionOfficeIndictmentsAccessWhereOptions,
    displayCases: expandCasesWithDefendants,
  })

// Waiting for an answer to a request for leave to appeal. A request the office
// registers for the defendant is kept on the district court verdict in both
// rounds, so what it is about follows from the verdict that counts:
// - in the district court round it counts while that verdict is not appealed;
// - once the court of appeals verdict is in effect it is about that verdict.
//   The appeal date on the district court verdict is then not asked: it is
//   what the defendant's own appeal to the court of appeals left behind.
// The public prosecution's own request is its decision on the court of appeals
// verdict.
//
// Each defendant is judged by their own round. A co-defendant the completed
// verdict appeal did not concern stays on the list for their request about the
// district court verdict, while one it did concern is let go once the court of
// appeals verdict has been appealed to the supreme court, whoever asked for
// leave.
export const publicProsecutionOfficeIndictmentsRequestedAppealWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_closed_without_enforcement: { [Op.not]: true } },
            {
              [Op.or]: [
                {
                  [Op.and]: [
                    literal(`EXISTS (
                      SELECT 1
                      FROM verdict
                      WHERE verdict.defendant_id = defendants.id
                        AND verdict.defendant_has_requested_appeal = TRUE
                        AND verdict.appeal_date IS NULL
                        AND verdict.created = (
                            SELECT MAX(v2.created)
                            FROM verdict v2
                            WHERE v2.defendant_id = defendants.id
                        )
                    )`),
                    buildAppealVerdictInEffectCondition(false),
                  ],
                },
                {
                  [Op.and]: [
                    buildAppealVerdictInEffectCondition(true),
                    literal(`EXISTS (
                      SELECT 1
                      FROM verdict
                      WHERE verdict.defendant_id = "defendants".id
                        AND verdict.defendant_has_requested_appeal = TRUE
                        AND verdict.created = (
                          SELECT MAX(v2.created)
                          FROM verdict v2
                          WHERE v2.defendant_id = "defendants".id
                        )
                    )`),
                    buildAppealedToSupremeCourtCondition(false),
                  ],
                },
                {
                  [Op.and]: [
                    afterVerdictAppeal(
                      AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
                    ),
                    buildAppealedToSupremeCourtCondition(false),
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

// The court of appeals verdict on the defendant has been appealed to the
// supreme court. The list is where the case is kept meanwhile, so nothing is
// asked about how the verdict was reviewed or served.
export const publicProsecutionOfficeIndictmentsSupremeCourtWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            { is_closed_without_enforcement: { [Op.not]: true } },
            buildAppealVerdictInEffectCondition(true),
            buildAppealedToSupremeCourtCondition(true),
          ],
        },
      },
    },
    where: {
      [Op.and]: [
        publicProsecutionOfficeIndictmentsAccessWhereOptions,
        { indictment_reviewer_id: { [Op.not]: null } },
      ],
    },
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })
