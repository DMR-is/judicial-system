import { ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'

import type { RolesRule } from '@judicial/judicial-system/auth'
import { RolesGuard } from '@judicial/judicial-system/auth'
import {
  AppealCaseType,
  courtOfAppealsRoles,
  InstitutionType,
  UserRole,
} from '@judicial/judicial-system/types'

import { AppealCaseController } from '../../appealCase.controller'
import {
  courtOfAppealsAssistantUpdateRule,
  courtOfAppealsJudgeUpdateRule,
  courtOfAppealsRegistrarUpdateRule,
  prosecutorRepresentativeUpdateRule,
  prosecutorUpdateRule,
} from '../../guards/rolesRules'

// RolesGuard rejects an update naming a field the user's rule does not list,
// so the lists are what decides who may record the verdict appeal status.
describe('AppealCaseController - Update rules', () => {
  const dtoFields = (rule: RolesRule) =>
    (rule as { dtoFields?: string[] }).dtoFields ?? []

  it.each([
    ['judge', courtOfAppealsJudgeUpdateRule],
    ['registrar', courtOfAppealsRegistrarUpdateRule],
    ['assistant', courtOfAppealsAssistantUpdateRule],
  ])(
    'should let a court of appeals %s record the verdict appeal status',
    (_, rule) => {
      expect(dtoFields(rule)).toContain('verdictAppealStatus')
    },
  )

  it.each([
    ['prosecutor', prosecutorUpdateRule],
    ['prosecutor representative', prosecutorRepresentativeUpdateRule],
  ])('should not let a %s record the verdict appeal status', (_, rule) => {
    expect(dtoFields(rule)).not.toContain('verdictAppealStatus')
  })

  it.each([
    ['judge', courtOfAppealsJudgeUpdateRule],
    ['registrar', courtOfAppealsRegistrarUpdateRule],
    ['assistant', courtOfAppealsAssistantUpdateRule],
  ])(
    'should let a court of appeals %s record the date a verdict appeal ended',
    (_, rule) => {
      expect(dtoFields(rule)).toContain('appealRulingDate')
    },
  )

  it.each([
    ['prosecutor', prosecutorUpdateRule],
    ['prosecutor representative', prosecutorRepresentativeUpdateRule],
  ])('should not let a %s record the date an appeal ended', (_, rule) => {
    expect(dtoFields(rule)).not.toContain('appealRulingDate')
  })

  // Runs the route's own rules through the guard for every role, so a role
  // given a rule on the route is held to the same answer as the ones above.
  describe('through the update route', () => {
    const update: unknown = Reflect.get(
      AppealCaseController.prototype,
      'update',
    )

    // A ruling appeal of a case the user's office prosecutes: the
    // prosecution's rule asks for that, on top of the fields.
    const prosecutorsOfficeId = 'prosecutors-office-id'

    const canUpdate = (
      role: UserRole,
      body: Record<string, unknown>,
      institutionId = prosecutorsOfficeId,
    ) => {
      if (typeof update !== 'function') {
        throw new Error('No update handler')
      }

      return new RolesGuard(new Reflector()).canActivate({
        getHandler: () => update,
        switchToHttp: () => ({
          getRequest: () => ({
            user: {
              currentUser: {
                role,
                institution: {
                  id: institutionId,
                  type: InstitutionType.POLICE_PROSECUTORS_OFFICE,
                },
              },
            },
            case: { prosecutorsOfficeId },
            appealCase: { appealType: AppealCaseType.RULING },
            body,
          }),
        }),
      } as unknown as ExecutionContext)
    }

    const otherRoles = Object.values(UserRole).filter(
      (role) => !courtOfAppealsRoles.includes(role),
    )

    // The refusals below are about the fields, not about the role being shut
    // out of the route.
    it('should let a prosecutor update what a prosecutor may', () => {
      expect(
        canUpdate(UserRole.PROSECUTOR, {
          requestAppealRulingNotToBePublished: true,
        }),
      ).toBe(true)
    })

    it.each([UserRole.PROSECUTOR, UserRole.PROSECUTOR_REPRESENTATIVE])(
      'should not let a %s at another office update a ruling appeal',
      (role) => {
        expect(
          canUpdate(
            role,
            { requestAppealRulingNotToBePublished: true },
            'public-prosecutors-office-id',
          ),
        ).toBe(false)
      },
    )

    it.each(courtOfAppealsRoles)(
      'should let a %s record the date a verdict appeal ended',
      (role) => {
        expect(canUpdate(role, { appealRulingDate: '2026-11-20' })).toBe(true)
      },
    )

    it.each(otherRoles)(
      'should not let a %s record the date a verdict appeal ended',
      (role) => {
        expect(canUpdate(role, { appealRulingDate: '2026-11-20' })).toBe(false)
      },
    )

    it.each(courtOfAppealsRoles)(
      'should let a %s name the appeal for the court',
      (role) => {
        expect(canUpdate(role, { courtOfAppealsCaseName: 'A v. B' })).toBe(true)
      },
    )

    it.each(otherRoles)(
      'should not let a %s name the appeal for the court',
      (role) => {
        expect(canUpdate(role, { courtOfAppealsCaseName: 'A v. B' })).toBe(
          false,
        )
      },
    )

    // The name the appeal summons is issued with is written with the summons
    // and by nobody through this route, the court of appeals included.
    it.each(Object.values(UserRole))(
      'should not let a %s change the name of the appeal summons',
      (role) => {
        expect(canUpdate(role, { caseName: 'A v. B' })).toBe(false)
      },
    )

    it.each(otherRoles)(
      'should not let a %s record the verdict appeal status',
      (role) => {
        expect(canUpdate(role, { verdictAppealStatus: 'COMPLETED' })).toBe(
          false,
        )
      },
    )
  })
})
