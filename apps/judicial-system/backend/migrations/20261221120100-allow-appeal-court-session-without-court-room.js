'use strict'

// The Court of Appeals can publish a session on its agenda before it has
// given it a room, so a session read from there may have none yet.
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.changeColumn('appeal_court_session', 'court_room', {
      type: Sequelize.STRING,
      allowNull: true,
    }),

  // A session without a room cannot be kept under the old rule
  down: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `UPDATE appeal_court_session SET court_room = ''
           WHERE court_room IS NULL`,
        { transaction },
      )
      await queryInterface.changeColumn(
        'appeal_court_session',
        'court_room',
        { type: Sequelize.STRING, allowNull: false },
        { transaction },
      )
    }),
}
