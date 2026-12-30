'use strict'

const columns = ['advocate_name', 'advocate_national_id', 'advocate_email']

module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction((t) =>
      Promise.all(
        columns.map((column) =>
          queryInterface.addColumn(
            'appeal_event_log',
            column,
            { type: Sequelize.STRING, allowNull: true },
            { transaction: t },
          ),
        ),
      ),
    ),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction((t) =>
      Promise.all(
        columns.map((column) =>
          queryInterface.removeColumn('appeal_event_log', column, {
            transaction: t,
          }),
        ),
      ),
    ),
}
