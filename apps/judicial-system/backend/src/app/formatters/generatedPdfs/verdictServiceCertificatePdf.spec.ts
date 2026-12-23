import { inflateSync } from 'zlib'

import { VerdictServiceStatus } from '@judicial/judicial-system/types'

import {
  AppealSummonsServiceRecipient,
  Case,
  CivilClaimant,
  Defendant,
} from '../../modules/repository'
import {
  type AppealSummonsRecipientParty,
  createAppealSummonsServiceCertificate,
  getAppealJudgesLine,
} from './verdictServiceCertificatePdf'

// The text of a generated pdf, in drawing order. The certificates use the
// standard fonts, whose text is drawn as hex strings in a one byte encoding.
const getPdfText = (pdf: Buffer): string =>
  [...pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .map(([, stream]) =>
      inflateSync(Buffer.from(stream, 'latin1')).toString('latin1'),
    )
    .flatMap((content) => [...content.matchAll(/<([0-9a-f]+)>/g)])
    .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'))
    .join('')
    .replace(/\s+/g, ' ')

describe('getAppealJudgesLine', () => {
  it('uses the singular label for a single judge', () => {
    expect(getAppealJudgesLine(['Judge One'])).toEqual({
      label: 'Dómari',
      value: 'Judge One',
    })
  })

  it('joins two judges with "og"', () => {
    expect(getAppealJudgesLine(['Judge One', 'Judge Two'])).toEqual({
      label: 'Dómarar',
      value: 'Judge One og Judge Two',
    })
  })

  it('separates judges with commas and the last one with "og"', () => {
    expect(
      getAppealJudgesLine([
        'Judge One',
        'Judge Two',
        'Judge Three',
        'Judge Four',
        'Judge Five',
      ]),
    ).toEqual({
      label: 'Dómarar',
      value: 'Judge One, Judge Two, Judge Three, Judge Four og Judge Five',
    })
  })

  it('reports no judge when the bench is empty', () => {
    expect(getAppealJudgesLine([])).toEqual({
      label: 'Dómari',
      value: 'Ekki skráður',
    })
  })
})

describe('createAppealSummonsServiceCertificate', () => {
  const theCase = {
    courtCaseNumber: 'S-1/2026',
    court: { name: 'Héraðsdómur Reykjavíkur' },
    verdictAppealCase: { appealCaseNumber: '99/2026' },
  } as Case

  const defendant = {
    name: 'Prófun Prófunardóttir',
    nationalId: '0000000000',
    address: 'Prófunargata 1',
    defenderName: 'Verjandi Héraðsdóms',
    appealDefenderName: 'Verjandi Landsréttar',
  } as Defendant

  const civilClaimant = {
    name: 'Krafa Kröfudóttir',
    nationalId: '0000000001',
  } as CivilClaimant

  const inPerson = {
    serviceStatus: VerdictServiceStatus.IN_PERSON,
    serviceDate: new Date(2026, 5, 10, 14, 30),
    servedBy: 'Birtir Birtisson',
    comment: 'Afhent á vinnustað',
  }

  const getText = async (
    recipient: AppealSummonsRecipientParty,
    service: Partial<AppealSummonsServiceRecipient>,
  ) =>
    getPdfText(
      await createAppealSummonsServiceCertificate({
        theCase,
        recipient,
        service: service as AppealSummonsServiceRecipient,
      }),
    )

  it('certifies the service on a defendant, without the verdict lines', async () => {
    const text = await getText({ defendant }, inPerson)

    expect(text).toContain(
      'Áfrýjunarstefna í máli nr. S-1/2026Héraðsdómur Reykjavíkur',
    )
    expect(text).toContain('Birtingaraðili: Birtir Birtisson')
    expect(text).toContain('Athugasemd: Afhent á vinnustað')
    expect(text).toContain(
      'Ákærði: Prófun Prófunardóttir, kt. 000000-0000 Prófunargata 1',
    )
    // The last line: no judge, closing sentence or decision follows it
    expect(text).toMatch(/Ákærandi: Ríkissaksóknari$/)
  })

  it('labels a civil claimant and says that no address is recorded', async () => {
    expect(await getText({ civilClaimant }, inPerson)).toContain(
      'Kröfuhafi: Krafa Kröfudóttir, kt. 000000-0001 Ekki skráð',
    )
  })

  it.each<
    [
      string,
      AppealSummonsRecipientParty,
      Partial<AppealSummonsServiceRecipient>,
      string,
    ]
  >([
    [
      'the appeal defender',
      { defendant },
      { ...inPerson, serviceStatus: VerdictServiceStatus.DEFENDER },
      'Athugasemd: Birt fyrir verjanda - Verjandi Landsréttar',
    ],
    [
      'the district court defender when the appeal has none',
      {
        defendant: { ...defendant, appealDefenderName: undefined } as Defendant,
      },
      { ...inPerson, serviceStatus: VerdictServiceStatus.DEFENDER },
      'Athugasemd: Birt fyrir verjanda - Verjandi Héraðsdóms',
    ],
    [
      'the legal paper, dated without a time of day',
      { defendant },
      {
        serviceStatus: VerdictServiceStatus.LEGAL_PAPER,
        serviceDate: new Date(2026, 5, 10),
      },
      'Birting tókst 10. júní 2026 Birtingarleið: Lögbirtingur',
    ],
    [
      'the digital mailbox',
      { defendant },
      {
        serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
        serviceDate: new Date(2026, 5, 10, 14, 30),
      },
      'Birtingarleið: Rafrænt pósthólf island.is',
    ],
  ])(
    'certifies service through %s',
    async (_, recipient, service, expected) => {
      expect(await getText(recipient, service)).toContain(expected)
    },
  )
})
