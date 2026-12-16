import {
  getRequestCaseDefenderDefendants,
  isDefenderOfRequestCaseDefendant,
} from './defendant'

describe('isDefenderOfRequestCaseDefendant', () => {
  const defendants = [
    { defenderNationalId: '1111111111' },
    { defenderNationalId: '2222222222' },
  ]

  it('is true for the defender of any defendant', () => {
    expect(isDefenderOfRequestCaseDefendant('2222222222', defendants)).toBe(
      true,
    )
  })

  it('is false for a user who defends no defendant', () => {
    expect(isDefenderOfRequestCaseDefendant('3333333333', defendants)).toBe(
      false,
    )
  })

  it('is false without a national id', () => {
    expect(isDefenderOfRequestCaseDefendant(undefined, [{}])).toBe(false)
    expect(
      isDefenderOfRequestCaseDefendant('', [{ defenderNationalId: '' }]),
    ).toBe(false)
  })

  it('is false without defendants', () => {
    expect(isDefenderOfRequestCaseDefendant('1111111111', undefined)).toBe(
      false,
    )
    expect(isDefenderOfRequestCaseDefendant('1111111111', [])).toBe(false)
  })
})

describe('getRequestCaseDefenderDefendants', () => {
  const defendants = [
    { id: 'd1', defenderNationalId: '1111111111' },
    { id: 'd2', defenderNationalId: '2222222222' },
    { id: 'd3', defenderNationalId: '1111111111' },
  ]

  it('returns every defendant the user defends', () => {
    expect(
      getRequestCaseDefenderDefendants('1111111111', defendants).map(
        (defendant) => defendant.id,
      ),
    ).toEqual(['d1', 'd3'])
  })

  it('returns nothing for a user who defends no defendant', () => {
    expect(getRequestCaseDefenderDefendants('3333333333', defendants)).toEqual(
      [],
    )
  })

  it('returns nothing without a national id or defendants', () => {
    expect(
      getRequestCaseDefenderDefendants(undefined, [{ defenderNationalId: '' }]),
    ).toEqual([])
    expect(getRequestCaseDefenderDefendants('1111111111', undefined)).toEqual(
      [],
    )
  })
})
