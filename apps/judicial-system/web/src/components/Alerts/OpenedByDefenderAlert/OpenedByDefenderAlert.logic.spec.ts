import { getOpenedByDefenderMessage } from './OpenedByDefenderAlert.logic'

const firstDefender = '0000000001'
const secondDefender = '0000000002'

const caseOpened = '2026-11-05T13:41:00.000Z'

const jon = {
  id: 'defendant-1',
  name: 'Jón Jónsson',
  defenderNationalId: firstDefender,
}
const anna = {
  id: 'defendant-2',
  name: 'Anna Önnudóttir',
  defenderNationalId: secondDefender,
}

describe('getOpenedByDefenderMessage', () => {
  it.each([
    {
      description: 'nothing when no one has opened the case',
      openedByDefender: undefined,
      defendants: [jon, anna],
      expected: undefined,
    },
    {
      description: 'no name when the case has one defendant',
      openedByDefender: caseOpened,
      defendants: [{ ...jon, openedByDefenderDate: caseOpened }],
      expected:
        'Verjandi hefur opnað málið í Réttarvörslugátt 5. nóvember 2026 kl. 13:41.',
    },
    {
      description: 'no name when no opening is recorded for a defendant',
      openedByDefender: caseOpened,
      defendants: [jon, anna],
      expected:
        'Verjandi hefur opnað málið í Réttarvörslugátt 5. nóvember 2026 kl. 13:41.',
    },
    {
      description: 'the one defendant whose defender has opened',
      openedByDefender: caseOpened,
      defendants: [{ ...jon, openedByDefenderDate: caseOpened }, anna],
      expected:
        'Verjandi eftirfarandi varnaraðila hefur opnað málið í Réttarvörslugátt 5. nóvember 2026 kl. 13:41: Jón Jónsson',
    },
    {
      description: 'both defendants of one defender, with the first opening',
      openedByDefender: caseOpened,
      defendants: [
        { ...jon, openedByDefenderDate: '2026-11-06T09:12:00.000Z' },
        {
          ...anna,
          defenderNationalId: firstDefender,
          openedByDefenderDate: caseOpened,
        },
      ],
      expected:
        'Verjandi eftirfarandi varnaraðila hefur opnað málið í Réttarvörslugátt 5. nóvember 2026 kl. 13:41: Jón Jónsson, Anna Önnudóttir',
    },
    {
      description: 'each defendant with a time when several defenders opened',
      openedByDefender: caseOpened,
      defendants: [
        { ...jon, openedByDefenderDate: caseOpened },
        { ...anna, openedByDefenderDate: '2026-11-06T09:12:00.000Z' },
      ],
      expected:
        'Verjendur eftirfarandi varnaraðila hafa opnað málið í Réttarvörslugátt: Jón Jónsson (5. nóvember 2026 kl. 13:41), Anna Önnudóttir (6. nóvember 2026 kl. 09:12)',
    },
  ])('gives $description', ({ openedByDefender, defendants, expected }) => {
    expect(getOpenedByDefenderMessage({ openedByDefender, defendants })).toBe(
      expected,
    )
  })
})
