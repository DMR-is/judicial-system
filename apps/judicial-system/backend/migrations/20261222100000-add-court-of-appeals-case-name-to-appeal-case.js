'use strict'

module.exports = {
  up: (queryInterface, Sequelize) => {
    return queryInterface.addColumn(
      'appeal_case',
      'court_of_appeals_case_name',
      { type: Sequelize.TEXT, allowNull: true },
    )
  },

  down: (queryInterface) => {
    return queryInterface.removeColumn(
      'appeal_case',
      'court_of_appeals_case_name',
    )
  },
}
