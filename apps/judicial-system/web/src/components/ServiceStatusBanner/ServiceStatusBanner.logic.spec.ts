import type { Lawyer } from '@judicial/judicial-system/types'
import { VerdictServiceStatus } from '@judicial/judicial-system-web/src/graphql/schema'

import {
  findLawyer,
  getServedBannerText,
  getServedMessages,
} from './ServiceStatusBanner.logic'

const serviceDate = '2026-12-11T12:33:00.000Z'
const lawyer = { name: 'Lára Lögmaður', practice: 'Lögfræðistofan' }

describe('getServedMessages', () => {
  it('names who served it, when, and the comment for in-person service', () => {
    expect(
      getServedMessages({
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate,
        servedBy: 'Lögreglumaður 1',
        comment: 'Afhent á vinnustað',
      }),
    ).toEqual([
      expect.stringMatching(/^Lögreglumaður 1 - 11\.12\.2026 kl\. \d\d:33$/),
      'Afhent á vinnustað',
    ])
  })

  it('names the defender for service on the defender', () => {
    expect(
      getServedMessages(
        {
          serviceStatus: VerdictServiceStatus.DEFENDER,
          serviceDate,
          servedBy: 'Lögreglumaður 1',
          comment: 'Not shown',
        },
        lawyer,
      ),
    ).toEqual([
      expect.stringMatching(/^Lögreglumaður 1 - 11\.12\.2026 kl\. /),
      'Birt fyrir verjanda - Lára Lögmaður Lögfræðistofan',
    ])
  })

  it('names the mailbox for electronic service', () => {
    expect(
      getServedMessages({
        serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
        serviceDate,
        comment: 'Not shown',
      }),
    ).toEqual([
      expect.stringMatching(
        /^Rafrænt pósthólf island\.is - 11\.12\.2026 kl\. /,
      ),
    ])
  })

  it('leaves the other statuses to the banner', () => {
    expect(
      getServedMessages({ serviceStatus: VerdictServiceStatus.LEGAL_PAPER }),
    ).toBeUndefined()
  })
})

describe('getServedBannerText', () => {
  it('puts the first line in the message and leaves out empty lines', () => {
    expect(
      getServedBannerText(
        {
          serviceStatus: VerdictServiceStatus.IN_PERSON,
          serviceDate,
          servedBy: 'Lögreglumaður 1',
          comment: null,
        },
        undefined,
        'Birt',
      ),
    ).toEqual({
      message: expect.stringMatching(/^Lögreglumaður 1 - 11\.12\.2026/),
      details: [],
    })
  })

  it('falls back when the status has no shared wording', () => {
    expect(
      getServedBannerText(
        { serviceStatus: VerdictServiceStatus.LEGAL_PAPER },
        undefined,
        'Birt',
      ),
    ).toEqual({ message: 'Birt', details: [] })
  })
})

describe('findLawyer', () => {
  it('finds the lawyer by national id', () => {
    const lawyers = [{ nationalId: '1111111111', name: 'A' }] as Lawyer[]

    expect(findLawyer(lawyers, '1111111111')?.name).toBe('A')
    expect(findLawyer(lawyers, '2222222222')).toBeUndefined()
    expect(findLawyer(lawyers, null)).toBeUndefined()
  })
})
