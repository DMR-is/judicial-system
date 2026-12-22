import { getCourtOfAppealsCaseName } from './courtOfAppealsCaseName'

describe('getCourtOfAppealsCaseName', () => {
  const defendants = [{ name: 'Kristinn Kristinsson' }]

  it.each([
    [
      "is the court's own name once it has given one",
      { caseName: 'Ákæruvaldið gegn A', courtOfAppealsCaseName: 'Mál B' },
      'Mál B',
    ],
    [
      'follows the name of the appeal summons until then',
      { caseName: 'Ákæruvaldið gegn A', courtOfAppealsCaseName: null },
      'Ákæruvaldið gegn A',
    ],
    [
      'names every accused when the summons has no name either',
      { caseName: null, courtOfAppealsCaseName: null },
      'Ákæruvaldið gegn Kristni Kristinssyni',
    ],
    // Reading through here would refill the field as the court clears it,
    // and let the court move on with a name it has just removed.
    [
      'stays empty while the court has cleared its own name',
      { caseName: 'Ákæruvaldið gegn A', courtOfAppealsCaseName: '' },
      '',
    ],
  ])('%s', (_, appealCase, expected) => {
    expect(getCourtOfAppealsCaseName(appealCase, defendants)).toBe(expected)
  })
})
