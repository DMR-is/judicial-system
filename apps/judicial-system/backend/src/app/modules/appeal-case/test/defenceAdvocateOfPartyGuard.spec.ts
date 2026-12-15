import {
  ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common'

import { UserRole } from '@judicial/judicial-system/types'

import { DefenceAdvocateOfPartyGuard } from '../guards/defenceAdvocateOfParty.guard'

describe('DefenceAdvocateOfPartyGuard', () => {
  const guard = new DefenceAdvocateOfPartyGuard()

  const activate = (request: Record<string, unknown>) =>
    guard.canActivate({
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext)

  const defender = { role: UserRole.DEFENDER, nationalId: '0101302989' }

  const ownDefendant = {
    id: 'own-defendant-id',
    isDefenderChoiceConfirmed: true,
    defenderNationalId: '0101302989',
  }

  const ownClaimant = {
    id: 'own-claimant-id',
    hasSpokesperson: true,
    isSpokespersonConfirmed: true,
    spokespersonNationalId: '0101302989',
  }

  it('lets a defender at their own client', () => {
    expect(
      activate({ user: { currentUser: defender }, defendant: ownDefendant }),
    ).toBe(true)
  })

  it('lets a spokesperson at their own claimant', () => {
    expect(
      activate({ user: { currentUser: defender }, civilClaimant: ownClaimant }),
    ).toBe(true)
  })

  it("keeps a defender away from another defendant's letter", () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: { ...ownDefendant, defenderNationalId: '0909713459' },
      }),
    ).toThrow(ForbiddenException)
  })

  // A defender picked but not yet confirmed by either court does not act
  // for the party.
  it('keeps an unconfirmed defender away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: { ...ownDefendant, isDefenderChoiceConfirmed: false },
      }),
    ).toThrow(ForbiddenException)
  })

  it('lets a confirmed appeal defender at their own client', () => {
    expect(
      activate({
        user: { currentUser: defender },
        defendant: {
          id: 'appeal-defendant-id',
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: '0101302989',
        },
      }),
    ).toBe(true)
  })

  it('keeps an unconfirmed appeal defender away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: {
          id: 'appeal-defendant-id',
          isAppealDefenderConfirmed: false,
          appealDefenderNationalId: '0101302989',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  it('keeps a waived appeal defender away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: {
          id: 'appeal-defendant-id',
          isAppealDefenderConfirmed: true,
          isAppealDefenderWaived: true,
          appealDefenderNationalId: '0101302989',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  it.each([
    ['not confirmed', { isSpokespersonConfirmed: false }],
    ['not recorded', { hasSpokesperson: false }],
  ])('keeps a spokesperson away when they are %s', (_name, fields) => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        civilClaimant: { ...ownClaimant, ...fields },
      }),
    ).toThrow(ForbiddenException)
  })

  it("keeps a spokesperson away from another claimant's letter", () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        civilClaimant: { ...ownClaimant, spokespersonNationalId: '0909713459' },
      }),
    ).toThrow(ForbiddenException)
  })

  it('lets a confirmed appeal spokesperson at their own claimant', () => {
    expect(
      activate({
        user: { currentUser: defender },
        civilClaimant: {
          id: 'appeal-claimant-id',
          isAppealSpokespersonConfirmed: true,
          appealSpokespersonNationalId: '0101302989',
        },
      }),
    ).toBe(true)
  })

  it('keeps a removed appeal spokesperson away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        civilClaimant: {
          id: 'appeal-claimant-id',
          hasAppealSpokesperson: false,
          isAppealSpokespersonConfirmed: true,
          appealSpokespersonNationalId: '0101302989',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  // The defence answers every civil claim on the case, so any defender on
  // the case sees every spokesperson's letter, whoever the claim is against.
  it("lets any defender on the case at a spokesperson's letter", () => {
    expect(
      activate({
        user: { currentUser: defender },
        case: { defendants: [ownDefendant] },
        civilClaimant: {
          ...ownClaimant,
          spokespersonNationalId: '0909713459',
          defendantIds: ['other-defendant-id'],
        },
      }),
    ).toBe(true)
  })

  it.each([
    ['an unconfirmed defender', { isDefenderChoiceConfirmed: false }],
    [
      'a waived appeal defender',
      {
        isDefenderChoiceConfirmed: false,
        isAppealDefenderConfirmed: true,
        isAppealDefenderWaived: true,
        appealDefenderNationalId: '0101302989',
      },
    ],
  ])(
    "keeps %s on the case away from a spokesperson's letter",
    (_name, fields) => {
      expect(() =>
        activate({
          user: { currentUser: defender },
          case: { defendants: [{ ...ownDefendant, ...fields }] },
          civilClaimant: {
            ...ownClaimant,
            spokespersonNationalId: '0909713459',
          },
        }),
      ).toThrow(ForbiddenException)
    },
  )

  // The party guard before this one puts the party on the request; a request
  // without one is a misordered chain, which is not something to refuse the
  // user over.
  it('fails a request that names no party', () => {
    expect(() => activate({ user: { currentUser: defender } })).toThrow(
      InternalServerErrorException,
    )
  })

  it('fails a request without a user', () => {
    expect(() => activate({ defendant: ownDefendant })).toThrow(
      InternalServerErrorException,
    )
  })

  // Which non-defence roles the route admits is the role rules' business.
  it('passes anyone who is not a defence user', () => {
    expect(
      activate({
        user: { currentUser: { role: UserRole.PUBLIC_PROSECUTOR_STAFF } },
        defendant: { ...ownDefendant, defenderNationalId: '0909713459' },
      }),
    ).toBe(true)
  })
})
