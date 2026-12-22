'use strict'

// Where the public prosecution is told that a defender has asked it to
// withdraw a verdict appeal. The same address already takes verdict appeals;
// contacts are looked up by institution and notification type.
const contact = {
  id: 'ceabe9d7-342f-4e71-8a28-49e440c3d39b',
  institution_id: '8f9e2f6d-6a00-4a5e-b39b-95fd110d762e',
  value: 'saksoknari@saksoknari.is',
  type: 'VERDICT_APPEAL_WITHDRAWAL_REQUESTED',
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
