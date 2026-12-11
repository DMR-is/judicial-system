'use strict'

// A verdict appeal is received when the court of appeals registers its case
// number. Every verdict appeal that already has one is moved from APPEALED to
// RECEIVED. The date it was received is not known, so it is left as it is.
// Ruling appeals are not touched.

module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `UPDATE "appeal_case"
         SET "appeal_state" = 'RECEIVED'
         WHERE "appeal_type" = 'VERDICT'
           AND "appeal_state" = 'APPEALED'
           AND "appeal_case_number" IS NOT NULL
           AND TRIM("appeal_case_number") <> ''`,
        { transaction },
      ),
    )
  },

  // Nothing to undo: an appeal moved here cannot be told apart from one
  // received by registering its case number afterwards.
  down: () => Promise.resolve(),
}
