import {
  AppealAppointmentKind,
  createAppealAppointmentLetter,
  getAppealAppointmentAddresseeLines,
  getAppealAppointmentBody,
  getAppealAppointmentCaseTitleLines,
  getAppealAppointmentSentence,
  getAppealAppointmentSubject,
} from './appealAppointmentLetterPdf'

describe('getAppealAppointmentSubject', () => {
  it('names the kind of advocate being appointed', () => {
    expect(
      getAppealAppointmentSubject(AppealAppointmentKind.DEFENDER, '593/2026'),
    ).toBe('Skipun verjanda í landsréttarmálinu nr. 593/2026:')

    expect(
      getAppealAppointmentSubject(
        AppealAppointmentKind.SPOKESPERSON,
        '593/2026',
      ),
    ).toBe('Skipun réttargæslumanns í landsréttarmálinu nr. 593/2026:')
  })

  // The number is recorded on a step that does not exist yet, so the letter
  // ships before it and says so in the shape of a case number.
  it('stands a placeholder in for a number not yet recorded', () => {
    expect(
      getAppealAppointmentSubject(AppealAppointmentKind.DEFENDER, null),
    ).toBe('Skipun verjanda í landsréttarmálinu nr. xxx/xxxx:')

    expect(
      getAppealAppointmentSubject(AppealAppointmentKind.DEFENDER, ''),
    ).toBe('Skipun verjanda í landsréttarmálinu nr. xxx/xxxx:')
  })
})

describe('getAppealAppointmentSentence', () => {
  // The sentence that does the appointing, with the notice about the deadline
  // running on from it as one paragraph. It names nobody: the title above it
  // already names the accused.
  it('appoints a defender', () => {
    expect(getAppealAppointmentSentence(AppealAppointmentKind.DEFENDER)).toBe(
      'Landsréttur skipar þig hér með verjanda ákærða. Tilkynnt verður ' +
        'síðar um frest til greinargerðar í málinu.',
    )
  })

  it('appoints a spokesperson', () => {
    expect(
      getAppealAppointmentSentence(AppealAppointmentKind.SPOKESPERSON),
    ).toBe(
      'Landsréttur skipar þig hér með réttargæslumann brotaþola. Tilkynnt ' +
        'verður síðar um frest til greinargerðar í málinu.',
    )
  })

  // The formal plural forces a gender on whoever the letter is sent to.
  it('does not address the advocate in the formal plural', () => {
    expect(
      getAppealAppointmentSentence(AppealAppointmentKind.DEFENDER),
    ).not.toContain('Þér')
  })
})

describe('getAppealAppointmentCaseTitleLines', () => {
  // Three lines, which is how a court document heads a case.
  it('breaks the case title the way the letter sets it', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Gervimanni Jónssyni',
        ['Gervimaður Jónsson'],
      ),
    ).toEqual(['Ákæruvaldið', 'gegn', 'Gervimanni Jónssyni'])
  })

  it('puts two accused on a line each, joined by og', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni Sigurði Jónssyni og Kristni Kristinssyni',
        ['Jón Sigurður Jónsson', 'Kristinn Kristinsson'],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Jóni Sigurði Jónssyni og',
      'Kristni Kristinssyni',
    ])
  })

  it('puts three accused on a line each, with commas and a final og', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni Sigurði Jónssyni, Kristni Kristinssyni og ' +
          'Díönu Davíðsdóttur',
        ['Jón Sigurður Jónsson', 'Kristinn Kristinsson', 'Díana Davíðsdóttir'],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Jóni Sigurði Jónssyni,',
      'Kristni Kristinssyni og',
      'Díönu Davíðsdóttur',
    ])
  })

  it('puts four accused on a line each', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni Sigurði Jónssyni, Kristni Kristinssyni, ' +
          'Díönu Davíðsdóttur og Gervimanni Jónssyni',
        [
          'Jón Sigurður Jónsson',
          'Kristinn Kristinsson',
          'Díana Davíðsdóttir',
          'Gervimaður Jónsson',
        ],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Jóni Sigurði Jónssyni,',
      'Kristni Kristinssyni,',
      'Díönu Davíðsdóttur og',
      'Gervimanni Jónssyni',
    ])
  })

  // The stored name often names only the accused who appealed, so the title
  // can list fewer accused than the case has.
  it('splits a title that names only some of the accused', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni Sigurði Jónssyni og Kristni Kristinssyni',
        ['Jón Sigurður Jónsson', 'Kristinn Kristinsson', 'Díana Davíðsdóttir'],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Jóni Sigurði Jónssyni og',
      'Kristni Kristinssyni',
    ])
  })

  // A company can carry " og " in its own name, and splitting there would
  // turn one accused into two.
  it('keeps a single accused whose name contains og on one line', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni og sonum ehf.',
        ['Jón og synir ehf.'],
      ),
    ).toEqual(['Ákæruvaldið', 'gegn', 'Jóni og sonum ehf.'])
  })

  // Listed last, the company's own " og " is the last one in the title, which
  // is exactly where the list would be broken.
  it('keeps every accused on one line when one of them is such a company', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Kristni Kristinssyni og Jóni og sonum ehf.',
        ['Kristinn Kristinsson', 'Jón og synir ehf.'],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Kristni Kristinssyni og Jóni og sonum ehf.',
    ])
  })

  it('keeps every accused on one line when a name contains a comma', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Byggingum, viðhaldi ehf. og Kristni Kristinssyni',
        ['Byggingar, viðhald ehf.', 'Kristinn Kristinsson'],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Byggingum, viðhaldi ehf. og Kristni Kristinssyni',
    ])
  })

  // With no names to check against, there is nothing to say a separator is
  // part of a name.
  it('splits when the case records no names', () => {
    expect(
      getAppealAppointmentCaseTitleLines(
        'Ákæruvaldið gegn Jóni Sigurði Jónssyni og Kristni Kristinssyni',
        [],
      ),
    ).toEqual([
      'Ákæruvaldið',
      'gegn',
      'Jóni Sigurði Jónssyni og',
      'Kristni Kristinssyni',
    ])
  })

  it('keeps a free-form case name on one line', () => {
    expect(
      getAppealAppointmentCaseTitleLines('Sérstakt heiti', [
        'Jón Sigurður Jónsson',
        'Kristinn Kristinsson',
      ]),
    ).toEqual(['Sérstakt heiti'])
  })

  it('splits on gegn even when the left side is not Ákæruvaldið', () => {
    expect(getAppealAppointmentCaseTitleLines('X gegn Y', ['Y'])).toEqual([
      'X',
      'gegn',
      'Y',
    ])
  })
})

describe('getAppealAppointmentAddresseeLines', () => {
  // Whichever role the court appoints them to, the person it writes to is a
  // lawyer, and both letters address them as one, with their firm beneath.
  it('addresses the advocate as a lawyer, over their firm', () => {
    expect(
      getAppealAppointmentAddresseeLines('Þórður Már Jónsson', 'Vivos lögmenn'),
    ).toEqual(['Þórður Már Jónsson lögmaður', 'Vivos lögmenn'])
  })

  // The register does not always record one, and a blank line in the address
  // block would look like something failed to print.
  it('leaves out a firm the register does not hold', () => {
    expect(getAppealAppointmentAddresseeLines('Þórður Már Jónsson')).toEqual([
      'Þórður Már Jónsson lögmaður',
    ])
  })
})

describe('getAppealAppointmentBody', () => {
  const letter = {
    courtName: 'Héraðsdóms Reykjavíkur',
    courtCaseNumber: 'S-4275/2025',
    caseName: 'Ákæruvaldið gegn Gervimanni Jónssyni',
    appealCaseNumber: '593/2026',
    appealSummonsDate: '2026-06-22T00:00:00.000Z',
  }

  it('reads as the letter it reproduces', () => {
    expect(getAppealAppointmentBody(letter)).toBe(
      'Landsrétti hefur borist dómur Héraðsdóms Reykjavíkur í máli nr. ' +
        'S-4275/2025; Ákæruvaldið gegn Gervimanni Jónssyni sem áfrýjað var ' +
        'með áfrýjunarstefnu útgefinni 22. júní 2026. Málsnúmer fyrir ' +
        'Landsrétti er 593/2026.',
    )
  })

  // The two unknowns read differently on purpose: the court of appeals number
  // is merely unrecorded, while the áfrýjunarstefna is a document nothing in
  // the portal creates yet.
  it('marks a missing appeal case number as unrecorded', () => {
    expect(
      getAppealAppointmentBody({ ...letter, appealCaseNumber: null }),
    ).toContain('Málsnúmer fyrir Landsrétti er xxx/xxxx.')
  })

  it('marks the appeal summons as not yet built', () => {
    expect(
      getAppealAppointmentBody({ ...letter, appealSummonsDate: null }),
    ).toContain('með áfrýjunarstefnu útgefinni Ekki skráð.')
  })

  it('keeps the district court number out of the placeholder', () => {
    expect(
      getAppealAppointmentBody({ ...letter, appealCaseNumber: null }),
    ).toContain('í máli nr. S-4275/2025;')
  })
})

describe('createAppealAppointmentLetter', () => {
  const letter = {
    kind: AppealAppointmentKind.DEFENDER,
    advocateName: 'Þórður Már Jónsson',
    caseName: 'Ákæruvaldið gegn Gervimanni Jónssyni',
    defendantNames: ['Gervimaður Jónsson'],
    courtName: 'Héraðsdóms Reykjavíkur',
    courtCaseNumber: 'S-4275/2025',
    appealCaseNumber: '593/2026',
    appealSummonsDate: '2026-06-22T00:00:00.000Z',
    appointedBy: {
      name: 'Some Person',
      title: 'aðstoðarmaður dómara',
    },
    appointedDate: '2026-08-13T00:00:00.000Z',
    copyTo: ['Hrafnhildur M. Gunnarsdóttir saksóknari'],
  }

  it('renders a pdf', async () => {
    const pdf = await createAppealAppointmentLetter(letter)

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(0)
  })

  // A spokesperson's letter copies the defender as well as the prosecutor,
  // which a defender's does not.
  it('renders the spokesperson letter with its longer copy list', async () => {
    const pdf = await createAppealAppointmentLetter({
      ...letter,
      kind: AppealAppointmentKind.SPOKESPERSON,
      copyTo: [
        'Hrafnhildur M. Gunnarsdóttir saksóknari',
        'Þórður Már Jónsson lögmaður',
      ],
    })

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('renders without a copy list', async () => {
    const pdf = await createAppealAppointmentLetter({ ...letter, copyTo: [] })

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  })

  // The stationery sits below the bottom margin, where pdfkit treats text as
  // overflow and moves it - and everything after it - onto a fresh page. That
  // turned this letter into three blank-ish pages once, so the page count is
  // worth asserting rather than trusting.
  describe('page count', () => {
    const countPages = (pdf: Buffer) =>
      (pdf.toString('latin1').match(/\/Type \/Page(?!s)/g) ?? []).length

    it('fits on one page', async () => {
      expect(countPages(await createAppealAppointmentLetter(letter))).toBe(1)
    })

    it('still fits with the longer copy list', async () => {
      const pdf = await createAppealAppointmentLetter({
        ...letter,
        kind: AppealAppointmentKind.SPOKESPERSON,
        copyTo: [
          'Hrafnhildur M. Gunnarsdóttir saksóknari',
          'Þórður Már Jónsson lögmaður',
          'Some Person lögmaður',
        ],
      })

      expect(countPages(pdf)).toBe(1)
    })

    // Each accused takes a line of the title, which pushes the body down.
    it('still fits with three accused in the title', async () => {
      const pdf = await createAppealAppointmentLetter({
        ...letter,
        caseName:
          'Ákæruvaldið gegn Jóni Sigurði Jónssyni, Kristni Kristinssyni og ' +
          'Díönu Davíðsdóttur',
        defendantNames: [
          'Jón Sigurður Jónsson',
          'Kristinn Kristinsson',
          'Díana Davíðsdóttir',
        ],
      })

      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
      expect(countPages(pdf)).toBe(1)
    })

    // A spokesperson's letter sets a title line and a copy line per accused,
    // and from seven of them the two no longer fit above the footer. The copy
    // list then starts a page of its own rather than overprinting it.
    it.each([
      [6, 1],
      [7, 2],
      [8, 2],
    ])(
      'sets a spokesperson letter with %i accused on %i page(s)',
      async (accused, pages) => {
        const names = Array.from(
          { length: accused },
          (_, index) => `Ákærða Númer ${index + 1}`,
        )

        const pdf = await createAppealAppointmentLetter({
          ...letter,
          kind: AppealAppointmentKind.SPOKESPERSON,
          caseName: `Ákæruvaldið gegn ${names.slice(0, -1).join(', ')} og ${
            names[names.length - 1]
          }`,
          defendantNames: names,
          copyTo: [
            'Hrafnhildur M. Gunnarsdóttir saksóknari',
            ...names.map((_, index) => `Verjandi Númer ${index + 1} lögmaður`),
          ],
        })

        expect(countPages(pdf)).toBe(pages)
      },
    )
  })
})
