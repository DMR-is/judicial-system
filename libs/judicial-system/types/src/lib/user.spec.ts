import { InstitutionType } from './institution'
import { isProsecutionUserAtOffice, UserRole } from './user'

describe('isProsecutionUserAtOffice', () => {
  const officeId = 'office-id'
  const userAt = (
    role: UserRole,
    id: string | undefined,
    type = InstitutionType.POLICE_PROSECUTORS_OFFICE,
  ) => ({ role, institution: { id, type } })

  it.each([UserRole.PROSECUTOR, UserRole.PROSECUTOR_REPRESENTATIVE])(
    'is true for a %s at the office',
    (role) => {
      expect(isProsecutionUserAtOffice(userAt(role, officeId), officeId)).toBe(
        true,
      )
    },
  )

  it("is true for a prosecutor at the public prosecutor's office when it is the office", () => {
    expect(
      isProsecutionUserAtOffice(
        userAt(
          UserRole.PROSECUTOR,
          officeId,
          InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        ),
        officeId,
      ),
    ).toBe(true)
  })

  it('is false for a prosecutor at another office', () => {
    expect(
      isProsecutionUserAtOffice(
        userAt(
          UserRole.PROSECUTOR,
          'other-office-id',
          InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        ),
        officeId,
      ),
    ).toBe(false)
  })

  it('is false for a user who is not a prosecution user', () => {
    expect(
      isProsecutionUserAtOffice(
        userAt(
          UserRole.PUBLIC_PROSECUTOR_STAFF,
          officeId,
          InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        ),
        officeId,
      ),
    ).toBe(false)
  })

  // Two missing ids must not match each other.
  it.each([undefined, null])(
    'is false when the office is %s, even for a user with no institution id',
    (missingOfficeId) => {
      expect(
        isProsecutionUserAtOffice(
          userAt(UserRole.PROSECUTOR, undefined),
          missingOfficeId,
        ),
      ).toBe(false)
    },
  )

  it('is false without a user', () => {
    expect(isProsecutionUserAtOffice(undefined, officeId)).toBe(false)
  })
})
