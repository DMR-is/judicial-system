'use strict'

// Where the public prosecution is told that the district court has sent files
// in a verdict appeal. The same address already takes verdict appeals;
// contacts are looked up by institution and notification type.
const contact = {
  id: '0d953136-52c8-430c-ace2-4fdb4ea1750b',
  institution_id: '8f9e2f6d-6a00-4a5e-b39b-95fd110d762e',
  value: 'saksoknari@saksoknari.is',
  type: 'DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT',
}

module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.transaction((t) =>
      queryInterface.bulkInsert(
        'institution_contact',
        [{ ...contact, created: new Date(), modified: new Date() }],
        { transaction: t },
      ),
    )
  },
  down: (queryInterface) => {
    return queryInterface.sequelize.transaction((t) =>
      queryInterface.bulkDelete(
        'institution_contact',
        { id: contact.id },
        { transaction: t },
      ),
    )
  },
}
