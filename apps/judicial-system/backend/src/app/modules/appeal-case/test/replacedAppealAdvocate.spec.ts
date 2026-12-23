import { v4 as uuid } from 'uuid'

import { AppealEventType } from '@judicial/judicial-system/types'

import { AppealEventLog } from '../../repository'
import { replacedAppealAdvocate } from '../appealCase.helpers'

/**
 * Who a party's latest confirmation took over from, which is who the court of
 * appeals has to tell that their appointment has lapsed.
 */
describe('replacedAppealAdvocate', () => {
  const defendantId = uuid()

  const former = {
    advocateName: 'Fyrri Verjandi',
    advocateNationalId: '1111111119',
    advocateEmail: 'fyrri@example.is',
  }
  const successor = {
    advocateName: 'Nýr Verjandi',
    advocateNationalId: '2222222229',
    advocateEmail: 'nyr@example.is',
  }

  // Oldest first, a minute apart, and handed over newest first so that the
  // order the rows arrive in decides nothing. Each is known by its place.
  const confirmations = (...advocates: Partial<AppealEventLog>[]) => ({
    appealEventLogs: advocates
      .map(
        (advocate, index) =>
          ({
            id: `confirmation-${index + 1}`,
            eventType: AppealEventType.ADVOCATE_CONFIRMED,
            defendantId,
            created: new Date(2026, 0, 1, 12, index),
            ...advocate,
          } as AppealEventLog),
      )
      .reverse(),
  })

  // Who the latest of the confirmations replaced.
  const replacedByLatest = (...advocates: Partial<AppealEventLog>[]) =>
    replacedAppealAdvocate(
      confirmations(...advocates),
      { defendantId },
      `confirmation-${advocates.length}`,
    )

  it('names the advocate confirmed before the one who stands now', () => {
    expect(replacedByLatest(former, successor)).toEqual({
      name: 'Fyrri Verjandi',
      nationalId: '1111111119',
      email: 'fyrri@example.is',
    })
  })

  it.each([
    ['the first confirmation', [successor]],
    // The court takes a confirmation back to correct a contact detail and
    // then confirms the same advocate again.
    [
      'the same advocate confirmed again',
      [former, { ...former, advocateEmail: 'leidrett@example.is' }],
    ],
    // An advocate typed in by hand has no national id to be recognised by.
    [
      'the same advocate confirmed again without a national id',
      [
        { advocateName: 'Fyrri Verjandi', advocateEmail: 'fyrri@example.is' },
        { advocateName: 'Fyrri Verjandi', advocateEmail: 'annad@example.is' },
      ],
    ],
    // A name typed in by hand gets corrected. The address is still theirs,
    // and must not be told it was both recorded and replaced.
    [
      'an advocate at the same address under a corrected name',
      [
        { advocateName: 'Fyrri Verjand', advocateEmail: 'fyrri@example.is' },
        { advocateName: 'Fyrri Verjandi', advocateEmail: ' Fyrri@Example.is' },
      ],
    ],
    // The party is confirmed to have no advocate: nobody took over.
    ['a confirmation that names nobody', [former, {}]],
    [
      'a former advocate with no address on record',
      [{ ...former, advocateEmail: undefined }, successor],
    ],
    // Only the confirmation just before the latest was replaced by it.
    ['an advocate replaced earlier', [former, successor, successor]],
  ])('names nobody for %s', (_, advocates) => {
    expect(replacedByLatest(...advocates)).toBeUndefined()
  })

  // Nobody was told when the party was confirmed to have no advocate, so the
  // advocate who stood before that is told once another takes the party on.
  it('looks past a confirmation that names nobody', () => {
    expect(replacedByLatest(former, {}, successor)).toEqual(
      expect.objectContaining({ email: 'fyrri@example.is' }),
    )
  })

  // The mail that records an advocate needs only an address, so an advocate
  // with nothing else on record was told once and has to be told again.
  it('names an advocate recorded by address alone', () => {
    expect(
      replacedByLatest(
        { advocateEmail: 'fyrri@example.is' },
        { advocateEmail: 'nyr@example.is' },
      ),
    ).toEqual(expect.objectContaining({ email: 'fyrri@example.is' }))
  })

  // A message handled late must still tell the advocate its own confirmation
  // replaced, whoever has been confirmed since.
  it('answers for the confirmation asked about, not the latest', () => {
    const third = { ...successor, advocateNationalId: '3333333339' }

    expect(
      replacedAppealAdvocate(
        confirmations(former, successor, third),
        { defendantId },
        'confirmation-2',
      ),
    ).toEqual(expect.objectContaining({ email: 'fyrri@example.is' }))
  })

  it('reads only the confirmations of the party asked about', () => {
    const civilClaimantId = uuid()
    const appealCase = confirmations(former, {
      ...successor,
      defendantId: undefined,
      civilClaimantId,
    })

    expect(
      replacedAppealAdvocate(appealCase, { civilClaimantId }, 'confirmation-2'),
    ).toBeUndefined()
  })
})
