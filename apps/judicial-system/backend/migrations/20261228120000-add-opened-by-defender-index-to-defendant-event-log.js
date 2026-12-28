'use strict'

module.exports = {
  up: (queryInterface) =>
    // One opening per defendant and defender. Partial, because the other event
    // types may repeat for the same defendant and user.
    queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX defendant_event_log_opened_by_defender_uidx
          ON defendant_event_log (defendant_id, national_id)
          WHERE event_type = 'OPENED_BY_DEFENDER'
        `,
        { transaction },
      ),
    ),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction((transaction) =>
      queryInterface.removeIndex(
        'defendant_event_log',
        'defendant_event_log_opened_by_defender_uidx',
        { transaction },
      ),
    ),
}
