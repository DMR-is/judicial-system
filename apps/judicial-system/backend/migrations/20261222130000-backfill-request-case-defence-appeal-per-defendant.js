'use strict'

// Moves what was recorded for the defence of a request case as a whole - in
// appeal_decision, appeal_event_log and case_file, all naming no defendant -
// to the defendants, now that the defence appeals per defendant, and stops new
// collective decisions from being recorded.
//
//   Decisions: every defendant without one of its own gets the decision.
//   Events, the first rule that applies:
//     - the case has one defendant: that defendant;
//     - an appeal made in court: each defendant that appealed in court;
//     - a withdrawal, which ended the appeal for the whole defence: every
//       defendant;
//     - all defendants share one defender: every defendant;
//     - otherwise the defendants whose defender wrote the event.
//   Files, the first rule that applies:
//     - one defendant, or one defender for all: the first defendant;
//     - otherwise the first defendant whose defender, by name, filed it, when
//       the name belongs to one defender only.
//
// A row no rule covers is left as it is and reported, rather than failing the
// deploy. Indictment cases are not touched: their events that name no party
// are still told apart by role.
//
// Safe to run again, and on a database without such rows: every step works
// only on rows that name no defendant.

const APPEAL_FILE_CATEGORIES = `(
  'DEFENDANT_APPEAL_BRIEF', 'DEFENDANT_APPEAL_BRIEF_CASE_FILE',
  'DEFENDANT_APPEAL_STATEMENT', 'DEFENDANT_APPEAL_STATEMENT_CASE_FILE',
  'DEFENDANT_APPEAL_CASE_FILE'
)`

const COLLECTIVE_DECISION = `
  ad.party_role = 'DEFENDANT'
  AND ad.ruling_file_id IS NULL
  AND ad.defendant_id IS NULL
`

const COLLECTIVE_EVENT = `
  e.user_role = 'DEFENDER'
  AND e.defendant_id IS NULL
  AND e.civil_claimant_id IS NULL
`

const COLLECTIVE_FILE = `
  cf.defendant_id IS NULL
  AND cf.state <> 'DELETED'
  AND cf.category IN ${APPEAL_FILE_CATEGORIES}
`

// The request cases and what decides how their rows are shared out
const REQUEST_CASE = `
  request_case AS (
    SELECT c.id AS case_id,
           count(*) = 1 AS has_one_defendant,
           count(DISTINCT replace(d.defender_national_id, '-', '')) = 1
             AND count(*) = count(d.defender_national_id) AS has_one_defender
      FROM "case" c
      JOIN defendant d ON d.case_id = c.id
     WHERE c.type <> 'INDICTMENT'
     GROUP BY c.id
  )
`

// The defendants a collective decision still stands for, as they have none of
// their own, in the order they were registered
const STANDS_FOR = `
  stands_for AS (
    SELECT ad.id AS decision_id, d.id AS defendant_id,
           row_number() OVER (
             PARTITION BY ad.id ORDER BY d.created, d.id
           ) AS place
      FROM appeal_decision ad
      JOIN "case" c ON c.id = ad.case_id AND c.type <> 'INDICTMENT'
      JOIN defendant d ON d.case_id = ad.case_id
     WHERE ${COLLECTIVE_DECISION}
       AND NOT EXISTS (
         SELECT 1
           FROM appeal_decision own
          WHERE own.case_id = ad.case_id
            AND own.ruling_file_id IS NULL
            AND own.party_role = 'DEFENDANT'
            AND own.defendant_id = d.id
       )
  )
`

// The first defendant takes over the row itself and the others get copies. The
// archive of an archived case knows the row by its id, and holds the only copy
// of its announcement. A copy's id is derived from the row and the defendant,
// so that restoring the case can tell whose copy it is
// (collectiveDecisionCopyId in caseArchive.ts).
const copyDecisions = `
  WITH ${STANDS_FOR}
  INSERT INTO appeal_decision
    (id, created, modified, case_id, ruling_file_id, party_role,
     defendant_id, decision, announcement, withdrawn_date)
  SELECT md5(ad.id::text || s.defendant_id::text)::uuid, ad.created,
         ad.modified, ad.case_id, NULL, ad.party_role, s.defendant_id,
         ad.decision, ad.announcement, ad.withdrawn_date
    FROM stands_for s
    JOIN appeal_decision ad ON ad.id = s.decision_id
   WHERE s.place > 1
`

const assignDecisions = `
  WITH ${STANDS_FOR}
  UPDATE appeal_decision ad
     SET defendant_id = s.defendant_id
    FROM stands_for s
   WHERE ad.id = s.decision_id
     AND s.place = 1
`

// What is left stands for no one: every defendant has a decision of its own
const deleteReplacedDecisions = `
  DELETE FROM appeal_decision ad
   USING "case" c
   WHERE c.id = ad.case_id
     AND c.type <> 'INDICTMENT'
     AND ${COLLECTIVE_DECISION}
     AND EXISTS (SELECT 1 FROM defendant d WHERE d.case_id = ad.case_id)
`

// Reads the decisions, so it runs once they have been moved. An event is
// replaced by a copy for each defendant, keeping its time and its actor.
const moveEvents = `
  WITH ${REQUEST_CASE},
  target AS (
    SELECT e.id AS event_id, d.id AS defendant_id
      FROM appeal_event_log e
      JOIN request_case r ON r.case_id = e.case_id
      JOIN defendant d ON d.case_id = e.case_id
      LEFT JOIN appeal_decision own
        ON own.case_id = e.case_id
       AND own.ruling_file_id IS NULL
       AND own.party_role = 'DEFENDANT'
       AND own.defendant_id = d.id
     WHERE ${COLLECTIVE_EVENT}
       AND CASE
             WHEN r.has_one_defendant THEN TRUE
             WHEN e.appeal_origin = 'IN_COURT' THEN own.decision = 'APPEAL'
             WHEN e.event_type = 'APPEAL_WITHDRAWN' THEN TRUE
             WHEN r.has_one_defender THEN TRUE
             ELSE replace(d.defender_national_id, '-', '')
                    = replace(e.national_id, '-', '')
           END
  ),
  copied AS (
    INSERT INTO appeal_event_log
      (id, created, case_id, appeal_case_id, event_type, user_role,
       defendant_id, national_id, user_name, user_title, institution_name,
       user_id, appeal_origin)
    SELECT gen_random_uuid(), e.created, e.case_id, e.appeal_case_id,
           e.event_type, e.user_role, t.defendant_id, e.national_id,
           e.user_name, e.user_title, e.institution_name, e.user_id,
           e.appeal_origin
      FROM target t
      JOIN appeal_event_log e ON e.id = t.event_id
  )
  DELETE FROM appeal_event_log WHERE id IN (SELECT event_id FROM target)
`

const assignFiles = `
  WITH ${REQUEST_CASE},
  target AS (
    SELECT DISTINCT ON (cf.id) cf.id AS file_id, d.id AS defendant_id
      FROM case_file cf
      JOIN request_case r ON r.case_id = cf.case_id
      JOIN defendant d ON d.case_id = cf.case_id
     WHERE ${COLLECTIVE_FILE}
       AND (
         r.has_one_defendant
         OR r.has_one_defender
         OR (
           d.defender_name IN (cf.submitted_by, cf.file_representative)
           AND (
             SELECT count(DISTINCT replace(n.defender_national_id, '-', ''))
               FROM defendant n
              WHERE n.case_id = cf.case_id
                AND n.defender_name IN (cf.submitted_by, cf.file_representative)
           ) = 1
         )
       )
     ORDER BY cf.id, d.created, d.id
  )
  UPDATE case_file cf
     SET defendant_id = t.defendant_id
    FROM target t
   WHERE cf.id = t.file_id
     AND cf.defendant_id IS NULL
`

// The decisions are counted on every case type, as the constraint covers all
const countLeftovers = `
  SELECT
    (SELECT count(*)::int FROM appeal_decision ad
      WHERE ${COLLECTIVE_DECISION}) AS decisions,
    (SELECT count(*)::int FROM appeal_event_log e
       JOIN "case" c ON c.id = e.case_id AND c.type <> 'INDICTMENT'
      WHERE ${COLLECTIVE_EVENT}) AS events,
    (SELECT count(*)::int FROM case_file cf
       JOIN "case" c ON c.id = cf.case_id AND c.type <> 'INDICTMENT'
      WHERE ${COLLECTIVE_FILE}) AS files
`

const dropPartyCheck = `
  ALTER TABLE appeal_decision
    DROP CONSTRAINT IF EXISTS appeal_decision_party_check
`

const addPartyCheck = (defendantRule) => `
  ALTER TABLE appeal_decision
    ADD CONSTRAINT appeal_decision_party_check CHECK (
      (party_role = 'PROSECUTOR'
        AND defendant_id IS NULL AND civil_claimant_id IS NULL) OR
      (party_role = 'DEFENDANT' AND civil_claimant_id IS NULL
        AND ${defendantRule}) OR
      (party_role = 'CIVIL_CLAIMANT'
        AND defendant_id IS NULL AND civil_claimant_id IS NOT NULL
        AND ruling_file_id IS NOT NULL)
    )
`

module.exports = {
  up: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction })

      // Every new backend task runs the migrations, so two can run this one at
      // the same time. The lock makes the second wait, and then find no rows
      // left to move. Its run still fails, as any migration run twice at once
      // does, when it records a migration the first has already recorded.
      //
      // The lock is the one the constraint needs. Taking a weaker one first
      // deadlocks with a request that has read the table and goes on to write.
      await run('LOCK TABLE appeal_decision IN ACCESS EXCLUSIVE MODE')

      await run(copyDecisions)
      await run(assignDecisions)
      await run(deleteReplacedDecisions)
      await run(moveEvents)
      await run(assignFiles)

      const [[leftovers]] = await run(countLeftovers)

      // NOT VALID lets a leftover stay, but holds for every write from now
      // on - also an update of the leftover, which has to be given a
      // defendant first
      await run(dropPartyCheck)
      await run(`${addPartyCheck('defendant_id IS NOT NULL')} NOT VALID`)

      if (leftovers.decisions === 0) {
        await run(
          `ALTER TABLE appeal_decision
             VALIDATE CONSTRAINT appeal_decision_party_check`,
        )
      }

      if (leftovers.decisions + leftovers.events + leftovers.files > 0) {
        console.warn(
          `Rows left without a defendant: ${leftovers.decisions} appeal decisions, ${leftovers.events} appeal events, ${leftovers.files} appeal files`,
        )
      }
    }),

  // Allows collective decisions again. The rows stay per defendant: nothing
  // tells a copied row from one recorded for its defendant, and the release
  // before this one reads both.
  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(dropPartyCheck, { transaction })
      await queryInterface.sequelize.query(
        addPartyCheck('(ruling_file_id IS NULL OR defendant_id IS NOT NULL)'),
        { transaction },
      )
    }),
}
