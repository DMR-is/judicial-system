'use strict'

// The Court of Appeals' address, which the police show as the issuer's
// address on a Court of Appeals verdict. The district courts were given
// theirs when the column was added.
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.transaction((t) =>
      queryInterface.bulkUpdate(
        'institution',
        { address: 'Vesturvör 2, Kópavogi' },
        { type: 'COURT_OF_APPEALS' },
        { transaction: t },
      ),
    )
  },
  down: (queryInterface) => {
    return queryInterface.sequelize.transaction((t) =>
      queryInterface.bulkUpdate(
        'institution',
        { address: null },
        { type: 'COURT_OF_APPEALS' },
        { transaction: t },
      ),
    )
  },
}
