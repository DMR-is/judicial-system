// Builds a fixture shaped like a Sequelize instance: its attributes are read
// through the prototype, as Sequelize's attribute getters are, and are not own
// properties, so spreading it loses them just as it does in production.
export const modelInstance = <T>(attributes: Record<string, unknown>): T =>
  Object.create({ ...attributes, toJSON: () => ({ ...attributes }) })
