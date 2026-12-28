import {
  AppealCaseState,
  AppealEventType,
} from '@judicial/judicial-system/types'

import { AppealAppointmentKind } from '../../../formatters/generatedPdfs/appealAppointmentLetterPdf'
import {
  AppealCase,
  AppealEventLog,
  AppealSummons,
  Case,
  CivilClaimant,
  Defendant,
} from '../../repository'
import {
  buildAppealAppointmentLetter,
  getAppealSummons,
} from '../appealAppointmentLetter'

const confirmation = (fields: Partial<AppealEventLog> = {}): AppealEventLog =>
  ({
    eventType: AppealEventType.ADVOCATE_CONFIRMED,
    userName: 'Some Person',
    userTitle: 'aðstoðarmaður dómara',
    institutionName: 'Landsréttur',
    created: new Date('2026-08-13'),
    ...fields,
  } as AppealEventLog)

const defendant = (fields: Partial<Defendant> = {}): Defendant =>
  ({
    id: 'defendant-id',
    name: 'Kristinn Kristinsson',
    isAppealDefenderConfirmed: true,
    appealDefenderName: 'Þórður Prufuson',
    ...fields,
  } as Defendant)

const civilClaimant = (fields: Partial<CivilClaimant> = {}): CivilClaimant =>
  ({
    id: 'civil-claimant-id',
    name: 'Jónína Jónsdóttir',
    isAppealSpokespersonConfirmed: true,
    appealSpokespersonName: 'Brynjar Sveinsson',
    ...fields,
  } as CivilClaimant)

const appealCase = (fields: Partial<AppealCase> = {}): AppealCase =>
  ({
    id: 'appeal-case-id',
    appealCaseNumber: '593/2026',
    appealEventLogs: [confirmation({ defendantId: 'defendant-id' })],
    ...fields,
  } as AppealCase)

const theCase = (fields: Partial<Case> = {}): Case =>
  ({
    id: 'case-id',
    courtCaseNumber: 'S-4275/2025',
    court: { name: 'Héraðsdómur Reykjavíkur' },
    indictmentReviewer: {
      name: 'Prufa Prufudóttir',
      title: 'saksóknari',
    },
    defendants: [defendant()],
    civilClaimants: [],
    verdictAppealCase: appealCase(),
    ...fields,
  } as Case)

describe('buildAppealAppointmentLetter', () => {
  it('writes a defender letter from the case and the confirmation', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase(),
      defendant: defendant(),
    })

    expect(letter).toEqual({
      kind: AppealAppointmentKind.DEFENDER,
      advocateName: 'Þórður Prufuson',
      advocatePractice: undefined,
      caseName: 'Ákæruvaldið gegn Kristni Kristinssyni',
      defendantNames: ['Kristinn Kristinsson'],
      courtName: 'Héraðsdóms Reykjavíkur',
      courtCaseNumber: 'S-4275/2025',
      appealCaseNumber: '593/2026',
      appealSummonsDate: undefined,
      appointedBy: {
        name: 'Some Person',
        title: 'aðstoðarmaður dómara',
        institution: 'Landsréttur',
      },
      appointedDate: new Date('2026-08-13'),
      copyTo: ['Prufa Prufudóttir saksóknari'],
    })
  })

  it('signs the letter with the confirmation in force', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        verdictAppealCase: appealCase({
          appealEventLogs: [
            confirmation({
              defendantId: 'defendant-id',
              userName: 'Fyrsti Staðfestandi',
              created: new Date('2026-08-13'),
            }),
            confirmation({
              defendantId: 'defendant-id',
              userName: 'Annar Staðfestandi',
              created: new Date('2026-09-01'),
            }),
          ],
        }),
      }),
      defendant: defendant(),
    })

    expect(letter?.appointedBy.name).toBe('Annar Staðfestandi')
    expect(letter?.appointedDate).toEqual(new Date('2026-09-01'))
  })

  it('reads the confirmation of this party and no other', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        verdictAppealCase: appealCase({
          appealEventLogs: [
            confirmation({
              civilClaimantId: 'civil-claimant-id',
              userName: 'Staðfesti réttargæslumann',
            }),
            confirmation({
              defendantId: 'defendant-id',
              userName: 'Staðfesti verjanda',
            }),
          ],
        }),
      }),
      defendant: defendant(),
    })

    expect(letter?.appointedBy.name).toBe('Staðfesti verjanda')
  })

  it('writes no letter for an advocate the court has not confirmed', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase(),
        defendant: defendant({ isAppealDefenderConfirmed: false }),
      }),
    ).toBeUndefined()
  })

  // "Ákærði óskar ekki eftir verjanda": the screen confirms the answer while
  // clearing the name, so confirmed alone does not mean somebody was appointed.
  it('writes no letter for a defendant who waived a defender', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase(),
        defendant: defendant({
          isAppealDefenderWaived: true,
          appealDefenderName: undefined,
        }),
      }),
    ).toBeUndefined()
  })

  // The screen clears the name when the waiver is ticked, but the API takes
  // the waiver on its own - so a confirmed, named defender can sit under a
  // waiver, and there is nobody to appoint.
  it('writes no letter for a waived defendant who still names a defender', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase(),
        defendant: defendant({ isAppealDefenderWaived: true }),
      }),
    ).toBeUndefined()
  })

  it("copies no waived defendant's defender on a spokesperson letter", () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        civilClaimants: [civilClaimant()],
        defendants: [defendant({ isAppealDefenderWaived: true })],
        verdictAppealCase: appealCase({
          appealEventLogs: [
            confirmation({ civilClaimantId: 'civil-claimant-id' }),
          ],
        }),
      }),
      civilClaimant: civilClaimant(),
    })

    expect(letter?.copyTo).toEqual([
      'Prufa Prufudóttir saksóknari',
      'Ekki skráð',
    ])
  })

  // The letter is signed and dated by whoever confirmed the advocate, and the
  // party row keeps neither.
  it('writes no letter when nothing records the confirmation', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase({
          verdictAppealCase: appealCase({ appealEventLogs: [] }),
        }),
        defendant: defendant(),
      }),
    ).toBeUndefined()
  })

  it('writes no letter once the appeal is withdrawn', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase({
          verdictAppealCase: appealCase({
            appealState: AppealCaseState.WITHDRAWN,
          }),
        }),
        defendant: defendant(),
      }),
    ).toBeUndefined()
  })

  it('writes no letter when the verdict was not appealed', () => {
    expect(
      buildAppealAppointmentLetter({
        theCase: theCase({ verdictAppealCase: undefined }),
        defendant: defendant(),
      }),
    ).toBeUndefined()
  })

  describe('civil claimants', () => {
    const caseWithClaimant = theCase({
      civilClaimants: [civilClaimant()],
      verdictAppealCase: appealCase({
        appealEventLogs: [
          confirmation({ civilClaimantId: 'civil-claimant-id' }),
        ],
      }),
    })

    it('appoints a spokesperson and copies the appointed defenders', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: caseWithClaimant,
        civilClaimant: civilClaimant(),
      })

      expect(letter?.kind).toBe(AppealAppointmentKind.SPOKESPERSON)
      expect(letter?.advocateName).toBe('Brynjar Sveinsson')
      expect(letter?.copyTo).toEqual([
        'Prufa Prufudóttir saksóknari',
        'Þórður Prufuson lögmaður',
      ])
    })

    // The mirror of the defender case above: a confirmation of some other
    // party must not sign this party's letter.
    it('reads the confirmation of this claimant and no other', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          civilClaimants: [civilClaimant()],
          verdictAppealCase: appealCase({
            appealEventLogs: [
              confirmation({
                civilClaimantId: 'civil-claimant-id',
                userName: 'Staðfesti réttargæslumann',
                created: new Date('2026-08-13'),
              }),
              confirmation({
                defendantId: 'defendant-id',
                userName: 'Staðfesti verjanda',
                created: new Date('2026-09-01'),
              }),
            ],
          }),
        }),
        civilClaimant: civilClaimant(),
      })

      expect(letter?.appointedBy.name).toBe('Staðfesti réttargæslumann')
      expect(letter?.appointedDate).toEqual(new Date('2026-08-13'))
    })

    // Un-confirming does not delete the confirmation event, so the event alone
    // cannot stand in for the party row's answer.
    it('writes no letter for a spokesperson the court has not confirmed', () => {
      expect(
        buildAppealAppointmentLetter({
          theCase: caseWithClaimant,
          civilClaimant: civilClaimant({
            isAppealSpokespersonConfirmed: false,
          }),
        }),
      ).toBeUndefined()
    })

    // A réttargæslumaður is appointed by the court; a lögmaður is hired by the
    // claimant, so there is nothing for the court to appoint.
    it('writes no letter for a lawyer the claimant engaged', () => {
      expect(
        buildAppealAppointmentLetter({
          theCase: caseWithClaimant,
          civilClaimant: civilClaimant({ appealSpokespersonIsLawyer: true }),
        }),
      ).toBeUndefined()
    })
  })

  describe('the case title', () => {
    // An appeal with no stored name falls back to every accused in the case,
    // declined into the dative that follows "gegn".
    it.each([
      [['Kristinn Kristinsson'], 'Ákæruvaldið gegn Kristni Kristinssyni'],
      [
        ['Jón Jónsson', 'Anna Önnudóttir'],
        'Ákæruvaldið gegn Jóni Jónssyni og Önnu Önnudóttur',
      ],
      [
        ['Jón Jónsson', 'Anna Önnudóttir', 'Páll Pálsson'],
        'Ákæruvaldið gegn Jóni Jónssyni, Önnu Önnudóttur og Páli Pálssyni',
      ],
    ])('names every accused in the case: %s', (names, expected) => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          defendants: names.map((name, index) =>
            defendant({ id: `defendant-${index}`, name }),
          ),
        }),
        defendant: defendant(),
      })

      expect(letter?.caseName).toBe(expected)
      expect(letter?.defendantNames).toEqual(names)
    })

    it('prefers a case name stored on the appeal case', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          verdictAppealCase: appealCase({
            caseName: 'Ákæruvaldið gegn Páli Pálssyni',
          }),
        }),
        defendant: defendant(),
      })

      expect(letter?.caseName).toBe('Ákæruvaldið gegn Páli Pálssyni')
    })

    // The names are what tell the title whether a separator in it may be part
    // of a name, so they are every accused on the case, not the one this
    // letter is about, and a defendant with no name recorded adds nothing.
    it('carries the name of every accused in the case', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          defendants: [
            defendant({ id: 'first-id', name: 'Fyrsti Ákærði' }),
            defendant({ id: 'second-id', name: 'Annar Ákærði' }),
            defendant({ id: 'third-id', name: undefined }),
          ],
          verdictAppealCase: appealCase({
            caseName: 'Ákæruvaldið gegn Fyrsta Ákærða og Öðrum Ákærða',
            appealEventLogs: [confirmation({ defendantId: 'second-id' })],
          }),
        }),
        defendant: defendant({ id: 'second-id', name: 'Annar Ákærði' }),
      })

      expect(letter?.defendantNames).toEqual(['Fyrsti Ákærði', 'Annar Ákærði'])
    })
  })

  describe('the prosecution copy', () => {
    it('writes to the appeal prosecutor once one is assigned', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          appealProsecutor: {
            name: 'Áfrýjunar Saksóknari',
            title: 'saksóknari',
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
        }),
        defendant: defendant(),
      })

      expect(letter?.copyTo).toEqual(['Áfrýjunar Saksóknari saksóknari'])
    })

    it('carries the firm the caller looked up', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase(),
        defendant: defendant(),
        advocatePractice: 'Prufulögmenn',
      })

      expect(letter?.advocatePractice).toBe('Prufulögmenn')
    })

    it('names a party the case records nobody for', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          civilClaimants: [civilClaimant()],
          defendants: [
            defendant({ id: 'confirmed-id' }),
            defendant({
              id: 'unconfirmed-id',
              isAppealDefenderConfirmed: false,
              appealDefenderName: 'Óstaðfestur Verjandi',
            }),
          ],
          verdictAppealCase: appealCase({
            appealEventLogs: [
              confirmation({ civilClaimantId: 'civil-claimant-id' }),
            ],
          }),
        }),
        civilClaimant: civilClaimant(),
      })

      expect(letter?.copyTo).toEqual([
        'Prufa Prufudóttir saksóknari',
        'Þórður Prufuson lögmaður',
        'Ekki skráð',
      ])
    })

    // Two parties with nobody recorded are two gaps, not one: the line stands
    // for the party, so it is counted rather than collapsed the way a repeated
    // name is.
    it('names each unrecorded party separately', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({
          civilClaimants: [civilClaimant()],
          indictmentReviewer: undefined,
          defendants: [
            defendant({ id: 'first-id', isAppealDefenderConfirmed: false }),
            defendant({ id: 'second-id', isAppealDefenderConfirmed: false }),
          ],
          verdictAppealCase: appealCase({
            appealEventLogs: [
              confirmation({ civilClaimantId: 'civil-claimant-id' }),
            ],
          }),
        }),
        civilClaimant: civilClaimant(),
      })

      expect(letter?.copyTo).toEqual(['Ekki skráð', 'Ekki skráð', 'Ekki skráð'])
    })

    // One lawyer for several co-accused is routine, and each defendant row
    // carries its own copy of the name. The second case is the one the
    // national id would get wrong: the court picked the lawyer out of the
    // register for one of the accused and typed the same lawyer in for the
    // other, so only one of the two rows has an id to be the same person by.
    it.each([
      ['both picked from the lawyer register', '0101302989', '0101302989'],
      ['one picked from the register, one typed in', '0101302989', undefined],
      ['neither in the register', undefined, undefined],
    ])(
      'names a defender acting for two of the accused once: %s',
      (_name, firstNationalId, secondNationalId) => {
        const letter = buildAppealAppointmentLetter({
          theCase: theCase({
            civilClaimants: [civilClaimant()],
            defendants: [
              defendant({
                id: 'first-id',
                appealDefenderNationalId: firstNationalId,
              }),
              defendant({
                id: 'second-id',
                appealDefenderNationalId: secondNationalId,
              }),
            ],
            verdictAppealCase: appealCase({
              appealEventLogs: [
                confirmation({ civilClaimantId: 'civil-claimant-id' }),
              ],
            }),
          }),
          civilClaimant: civilClaimant(),
        })

        expect(letter?.copyTo).toEqual([
          'Prufa Prufudóttir saksóknari',
          'Þórður Prufuson lögmaður',
        ])
      },
    )

    it('says so when no prosecutor is recorded', () => {
      const letter = buildAppealAppointmentLetter({
        theCase: theCase({ indictmentReviewer: undefined }),
        defendant: defendant(),
      })

      expect(letter?.copyTo).toEqual(['Ekki skráð'])
    })
  })
})

describe('getAppealSummons', () => {
  const summons = (
    confirmedDate: Date | undefined,
    defendantIds: string[],
  ): AppealSummons =>
    ({
      confirmedDate,
      defendants: defendantIds.map((defendantId) => ({ defendantId })),
    } as AppealSummons)

  it('reads the summons issued against the defendant', () => {
    const found = getAppealSummons(
      [
        summons(new Date('2026-07-01'), ['other-defendant-id']),
        summons(new Date('2026-07-08'), ['defendant-id']),
      ],
      'defendant-id',
    )

    expect(found?.confirmedDate).toEqual(new Date('2026-07-08'))
  })

  // A corrected summons is confirmed again, and a later one naming the same
  // person replaces the earlier.
  it('takes the newest when several name the defendant', () => {
    const found = getAppealSummons(
      [
        summons(new Date('2026-07-08'), ['defendant-id']),
        summons(new Date('2026-07-01'), ['defendant-id']),
      ],
      'defendant-id',
    )

    expect(found?.confirmedDate).toEqual(new Date('2026-07-08'))
  })

  // A spokesperson's letter is about the case, so it is dated by when the
  // appeal was first lodged, against whichever of the accused.
  it('reads the earliest summons of the appeal for a civil claimant', () => {
    const found = getAppealSummons([
      summons(new Date('2026-07-01'), ['defendant-id']),
      summons(new Date('2026-07-08'), ['other-defendant-id']),
    ])

    expect(found?.confirmedDate).toEqual(new Date('2026-07-01'))
  })

  it('does not depend on the order the summonses come in', () => {
    const found = getAppealSummons([
      summons(new Date('2026-07-08'), ['other-defendant-id']),
      summons(new Date('2026-07-01'), ['defendant-id']),
      summons(new Date('2026-07-15'), ['third-defendant-id']),
    ])

    expect(found?.confirmedDate).toEqual(new Date('2026-07-01'))
  })

  // A draft is not issued, so it cannot be the earliest either.
  it('skips an unconfirmed summons for a civil claimant', () => {
    const found = getAppealSummons([
      summons(undefined, ['defendant-id']),
      summons(new Date('2026-07-08'), ['other-defendant-id']),
    ])

    expect(found?.confirmedDate).toEqual(new Date('2026-07-08'))
  })

  // A letter already issued must not change its date when a summons against
  // another of the accused is confirmed afterwards.
  it('keeps the date when a later summons is confirmed', () => {
    const issued = [summons(new Date('2026-07-01'), ['defendant-id'])]

    expect(getAppealSummons(issued)?.confirmedDate).toEqual(
      new Date('2026-07-01'),
    )
    expect(
      getAppealSummons([
        ...issued,
        summons(new Date('2026-07-20'), ['other-defendant-id']),
      ])?.confirmedDate,
    ).toEqual(new Date('2026-07-01'))
  })

  // A draft is not issued, whoever it names.
  it('ignores a summons that is not confirmed', () => {
    expect(
      getAppealSummons([summons(undefined, ['defendant-id'])], 'defendant-id'),
    ).toBeUndefined()
  })

  it('finds nothing when no summons names the defendant', () => {
    expect(
      getAppealSummons(
        [summons(new Date('2026-07-01'), ['other-defendant-id'])],
        'defendant-id',
      ),
    ).toBeUndefined()
  })
})

describe('buildAppealAppointmentLetter - the summons date', () => {
  it('dates the appeal by the summons issued against the defendant', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase(),
      defendant: defendant(),
      appealSummonses: [
        {
          confirmedDate: new Date('2026-07-08'),
          defendants: [{ defendantId: 'defendant-id' }],
        } as AppealSummons,
      ],
    })

    expect(letter?.appealSummonsDate).toEqual(new Date('2026-07-08'))
  })

  // The case name on the appeal case follows the summons edited last, so it
  // can name another of the accused than the summons the date comes from.
  it('names the case as the summons the date comes from does', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        civilClaimants: [civilClaimant()],
        verdictAppealCase: appealCase({
          caseName: 'Ákæruvaldið gegn Páli Pálssyni',
          appealEventLogs: [
            confirmation({ civilClaimantId: 'civil-claimant-id' }),
          ],
        }),
      }),
      civilClaimant: civilClaimant(),
      appealSummonses: [
        {
          confirmedDate: new Date('2026-07-01'),
          caseName: 'Ákæruvaldið gegn Kristni Kristinssyni',
          defendants: [{ defendantId: 'defendant-id' }],
        } as AppealSummons,
        {
          confirmedDate: new Date('2026-07-08'),
          caseName: 'Ákæruvaldið gegn Páli Pálssyni',
          defendants: [{ defendantId: 'other-defendant-id' }],
        } as AppealSummons,
      ],
    })

    expect(letter?.caseName).toBe('Ákæruvaldið gegn Kristni Kristinssyni')
    expect(letter?.appealSummonsDate).toEqual(new Date('2026-07-01'))
  })

  // The court appoints, so the name it gave the appeal is the letter's, over
  // both the summons and the name the appeal case carries for the summons.
  it('names the case as the court of appeals does once it has', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        verdictAppealCase: appealCase({
          caseName: 'Ákæruvaldið gegn Páli Pálssyni',
          courtOfAppealsCaseName: 'Ákæruvaldið gegn Kristni K. o.fl.',
        }),
      }),
      defendant: defendant(),
      appealSummonses: [
        {
          confirmedDate: new Date('2026-07-01'),
          caseName: 'Ákæruvaldið gegn Kristni Kristinssyni',
          defendants: [{ defendantId: 'defendant-id' }],
        } as AppealSummons,
      ],
    })

    expect(letter?.caseName).toBe('Ákæruvaldið gegn Kristni K. o.fl.')
  })

  it('falls back to the appeal case for a summons without a case name', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase({
        verdictAppealCase: appealCase({
          caseName: 'Ákæruvaldið gegn Páli Pálssyni',
        }),
      }),
      defendant: defendant(),
      appealSummonses: [
        {
          confirmedDate: new Date('2026-07-08'),
          defendants: [{ defendantId: 'defendant-id' }],
        } as AppealSummons,
      ],
    })

    expect(letter?.caseName).toBe('Ákæruvaldið gegn Páli Pálssyni')
  })

  it('leaves the date out when no summons has been issued', () => {
    const letter = buildAppealAppointmentLetter({
      theCase: theCase(),
      defendant: defendant(),
    })

    expect(letter?.appealSummonsDate).toBeUndefined()
  })
})
