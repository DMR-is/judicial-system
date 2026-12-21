'use strict'

// A session read from the Court of Appeals' published agenda carries the
// agenda's own id for the booking, which is how a later read recognises it.
// A session entered by hand has none; a unique index lets any number of
// those through.
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'appeal_court_session',
        'booking_id',
        { type: Sequelize.STRING, allowNull: true },
        { transaction },
      )
      await queryInterface.addIndex('appeal_court_session', ['booking_id'], {
        name: 'appeal_court_session_booking_id_key',
        unique: true,
        transaction,
      })
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeIndex(
        'appeal_court_session',
        'appeal_court_session_booking_id_key',
        { transaction },
      )
      await queryInterface.removeColumn('appeal_court_session', 'booking_id', {
        transaction,
      })
    }),
}
