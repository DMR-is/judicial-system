import { TIME_FORMAT } from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'
import { VerdictServiceStatus } from '@judicial/judicial-system-web/src/graphql/schema'

import {
  findLawyer,
  getServedBannerText,
  getServedMessages,
} from './ServiceStatusBanner.logic'

const serviceDate = '2026-12-11T12:33:00.000Z'
const servedAt = `${formatDate(serviceDate)} kl. ${formatDate(
  serviceDate,
  TIME_FORMAT,
)}`
const lawyer = { name: 'Lára Lögmaður', practice: 'Lögfræðistofan' }
const comment = 'Afhent á vinnustað'

describe('getServedMessages', () => {
  it.each([
    {
      case: 'in person',
      served: {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        servedBy: 'Jón',
        serviceDate,
        comment,
      },
      expected: [`Jón - ${servedAt}`, comment],
    },
    {
      case: 'in person without who served it',
      served: {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        serviceDate,
        comment,
      },
      expected: [`Birt ${servedAt}`, comment],
    },
    {
      case: 'in person without a date',
      served: {
        serviceStatus: VerdictServiceStatus.IN_PERSON,
        servedBy: 'Jón',
      },
      expected: ['Jón', undefined],
    },
    {
      case: 'on the defender',
      served: {
        serviceStatus: VerdictServiceStatus.DEFENDER,
        servedBy: 'Jón',
        serviceDate,
        comment,
      },
      lawyer,
      expected: [
        `Jón - ${servedAt}`,
        'Birt fyrir verjanda - Lára Lögmaður Lögfræðistofan',
      ],
    },
    {
      case: 'on the defender without who served it or the lawyer',
      served: { serviceStatus: VerdictServiceStatus.DEFENDER, serviceDate },
      expected: [`Birt ${servedAt}`, 'Birt fyrir verjanda'],
    },
    {
      case: 'electronically',
      served: {
        serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
        serviceDate,
        comment,
      },
      expected: [`Rafrænt pósthólf island.is - ${servedAt}`],
    },
    {
      case: 'electronically without a date',
      served: { serviceStatus: VerdictServiceStatus.ELECTRONICALLY },
      expected: ['Rafrænt pósthólf island.is'],
    },
  ])('words service $case', ({ served, lawyer, expected }) => {
    expect(getServedMessages(served, lawyer)).toEqual(expected)
  })
})

describe('getServedBannerText', () => {
  it('puts the first line in the message and leaves out empty lines', () => {
    expect(
      getServedBannerText(
        {
          serviceStatus: VerdictServiceStatus.IN_PERSON,
          servedBy: 'Jón',
          serviceDate,
        },
        undefined,
        'Birt',
      ),
    ).toEqual({ message: `Jón - ${servedAt}`, details: [] })
  })

  it('falls back when there is nothing to say about the service', () => {
    expect(
      getServedBannerText(
        { serviceStatus: VerdictServiceStatus.IN_PERSON },
        undefined,
        'Birt',
      ),
    ).toEqual({ message: 'Birt', details: [] })
  })
})

describe('findLawyer', () => {
  it('finds no one without a national id', () => {
    expect(findLawyer([], null)).toBeUndefined()
  })
})
