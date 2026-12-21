'use strict'

// A request case's defence now decides in court per defendant, so a case-level
// DEFENDANT row (ruling_file_id NULL) may name a defendant. The collective row
// recorded before that (no defendant) stays valid until it is backfilled.
// A ruling-order DEFENDANT row must still name its defendant.
const partyCheck = (defendantRule) => `
  ALTER TABLE appeal_decision
    ADD CONSTRAINT appeal_decision_party_check CHECK (
      (party_role = 'PROSECUTOR'
        AND defendant_id IS NULL AND civil_claimant_id IS NULL) OR
      (party_role = 'DEFENDANT' AND civil_claimant_id IS NULL
        AND ${defendantRule}) OR
      (party_role = 'CIVIL_CLAIMANT'
        AND defendant_id IS NULL AND civil_claimant_id IS NOT NULL
        AND ruling_file_id IS NOT NULL)
    )`

const dropPartyCheck =
  'ALTER TABLE appeal_decision DROP CONSTRAINT appeal_decision_party_check'

module.exports = {
  up: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(dropPartyCheck, { transaction })
      await queryInterface.sequelize.query(
        partyCheck('(ruling_file_id IS NULL OR defendant_id IS NOT NULL)'),
        { transaction },
      )
    }),

  // The old rule allows a request case only one, collective, defence row. Where
  // a case has none, its earliest per-defendant row becomes the collective one;
  // the other per-defendant rows are dropped. Decisions that differed between
  // defendants cannot be kept under the old rule.
  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `UPDATE appeal_decision SET defendant_id = NULL
           WHERE id IN (
             SELECT DISTINCT ON (case_id) id
               FROM appeal_decision own
               WHERE own.party_role = 'DEFENDANT'
                 AND own.ruling_file_id IS NULL
                 AND own.defendant_id IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM appeal_decision collective
                     WHERE collective.case_id = own.case_id
                       AND collective.party_role = 'DEFENDANT'
                       AND collective.ruling_file_id IS NULL
                       AND collective.defendant_id IS NULL
                 )
               ORDER BY case_id, created, id
           )`,
        { transaction },
      )
      await queryInterface.sequelize.query(
        `DELETE FROM appeal_decision
           WHERE party_role = 'DEFENDANT'
             AND ruling_file_id IS NULL
             AND defendant_id IS NOT NULL`,
        { transaction },
      )
      await queryInterface.sequelize.query(dropPartyCheck, { transaction })
      await queryInterface.sequelize.query(
        partyCheck(
          `((ruling_file_id IS NULL AND defendant_id IS NULL)
            OR (ruling_file_id IS NOT NULL AND defendant_id IS NOT NULL))`,
        ),
        { transaction },
      )
    }),
}
