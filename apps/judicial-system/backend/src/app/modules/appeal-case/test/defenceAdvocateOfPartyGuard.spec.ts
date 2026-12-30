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
    isAppealDefenderConfirmed: true,
    appealDefenderNationalId: '0101302989',
  }

  const ownClaimant = {
    id: 'own-claimant-id',
    isAppealSpokespersonConfirmed: true,
    appealSpokespersonNationalId: '0101302989',
  }

  it('lets a confirmed appeal defender at their own client', () => {
    expect(
      activate({ user: { currentUser: defender }, defendant: ownDefendant }),
    ).toBe(true)
  })

  it('lets a confirmed appeal spokesperson at their own claimant', () => {
    expect(
      activate({ user: { currentUser: defender }, civilClaimant: ownClaimant }),
    ).toBe(true)
  })

  it("keeps a defender away from another defendant's letter", () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: { ...ownDefendant, appealDefenderNationalId: '0909713459' },
      }),
    ).toThrow(ForbiddenException)
  })

  // The letter is the court of appeals' own: an advocate who only had the
  // party's case in the district court is not let at it.
  it('keeps a defender the district court confirmed away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: {
          id: 'district-defendant-id',
          isDefenderChoiceConfirmed: true,
          defenderNationalId: '0101302989',
          isAppealDefenderConfirmed: true,
          appealDefenderNationalId: '0909713459',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  it('keeps a spokesperson the district court confirmed away', () => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        civilClaimant: {
          id: 'district-claimant-id',
          hasSpokesperson: true,
          isSpokespersonConfirmed: true,
          spokespersonNationalId: '0101302989',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  it.each([
    ['unconfirmed', { isAppealDefenderConfirmed: false }],
    ['waived', { isAppealDefenderWaived: true }],
  ])('keeps an appeal defender away when they are %s', (_name, fields) => {
    expect(() =>
      activate({
        user: { currentUser: defender },
        defendant: { ...ownDefendant, ...fields },
      }),
    ).toThrow(ForbiddenException)
  })

  it.each([
    ['unconfirmed', { isAppealSpokespersonConfirmed: false }],
    ['removed', { hasAppealSpokesperson: false }],
  ])('keeps an appeal spokesperson away when they are %s', (_name, fields) => {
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
        civilClaimant: {
          ...ownClaimant,
          appealSpokespersonNationalId: '0909713459',
        },
      }),
    ).toThrow(ForbiddenException)
  })

  // The defence answers every civil claim in the appeal, so any defender
  // confirmed for it sees every spokesperson's letter, whoever the claim is
  // against.
  it("lets any appeal defender on the case at a spokesperson's letter", () => {
    expect(
      activate({
        user: { currentUser: defender },
        case: { defendants: [ownDefendant] },
        civilClaimant: {
          ...ownClaimant,
          appealSpokespersonNationalId: '0909713459',
        },
      }),
    ).toBe(true)
  })

  it.each([
    [
      'a defender the district court confirmed',
      {
        isDefenderChoiceConfirmed: true,
        defenderNationalId: '0101302989',
        appealDefenderNationalId: '0909713459',
      },
    ],
    ['a waived appeal defender', { isAppealDefenderWaived: true }],
  ])(
    "keeps %s on the case away from a spokesperson's letter",
    (_name, fields) => {
      expect(() =>
        activate({
          user: { currentUser: defender },
          case: { defendants: [{ ...ownDefendant, ...fields }] },
          civilClaimant: {
            ...ownClaimant,
            appealSpokespersonNationalId: '0909713459',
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
        defendant: {
          ...ownDefendant,
          appealDefenderNationalId: '0909713459',
        },
      }),
    ).toBe(true)
  })
})
