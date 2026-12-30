import fetch from 'isomorphic-fetch'

import type { Logger } from '@judicial/logging'

import { CourtPublicationsClientServiceImplementation } from './courtPublicationsClient.service'

jest.mock('isomorphic-fetch')

const fakeResponse = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  statusText: '',
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  json: async () => body,
})

const booking = (caseNumber: string) => ({
  bookingId: `booking-${caseNumber}`,
  caseNumberRaw: caseNumber,
  court: { code: 'landsrettur', name: 'Landsréttur' },
  scheduleDate: '2026-12-17T09:00:00',
  bookingType: 'Aðalmeðferð',
})

describe('CourtPublicationsClientServiceImplementation', () => {
  const mockFetch = fetch as unknown as jest.Mock
  let service: CourtPublicationsClientServiceImplementation

  beforeEach(() => {
    mockFetch.mockReset()

    service = new CourtPublicationsClientServiceImplementation(
      {
        tlsBasePathWithEnv: 'https://security-server/r1/IS-DEV',
        clientCert: '',
        clientKey: '',
        clientPem: '',
        courtMemberCode: '10019',
        clientId: 'IS-DEV/GOV/10014/Judicial-Client',
        apiPath: '/Court-Subsystem/court-publications',
        username: 'service-user',
        password: 'service-password',
        blocked: false,
        isConfigured: true,
      },
      { info: jest.fn(), warn: jest.fn() } as unknown as Logger,
    )
  })

  it('logs in again when a token is rejected and reads every booking once', async () => {
    let logins = 0
    mockFetch.mockImplementation(
      async (url: string, init: { headers: Record<string, string> }) => {
        if (url.endsWith('/Token')) {
          logins++
          return fakeResponse(200, {
            access_token: `token-${logins}`,
            token_type: 'bearer',
            expires_in: 3599,
          })
        }

        // Only the fresh token is accepted
        if (init.headers.Authorization !== 'Bearer token-2') {
          return fakeResponse(401, 'expired')
        }

        return new URL(url).searchParams.get('pageNumber') === '1'
          ? fakeResponse(200, {
              items: [booking('1/2026'), booking('2/2026')],
              total: 3,
            })
          : // Page 2 repeats a booking from page 1
            fakeResponse(200, {
              items: [booking('2/2026'), booking('3/2026')],
              total: 3,
            })
      },
    )

    const bookings = await service.getPublishedBookings({
      courts: ['landsrettur'],
      dateFrom: new Date('2026-12-16T00:00:00Z'),
    })

    expect(logins).toBe(2)
    expect(String(mockFetch.mock.calls[0][1].body)).toBe(
      'grant_type=password&username=service-user&password=service-password',
    )
    expect(bookings.map((b) => b.caseNumber)).toEqual([
      '1/2026',
      '2/2026',
      '3/2026',
    ])

    const [bookingsUrl, bookingsInit] = mockFetch.mock.calls[1]
    expect(bookingsUrl).toContain(
      'https://security-server/r1/IS-DEV/GOV/10019/Court-Subsystem/court-publications/v2/Booking/GetPublishedBookings?courts=landsrettur',
    )
    expect(bookingsUrl).toContain('dateFrom=2026-12-16T00%3A00%3A00')
    expect(bookingsInit.headers['X-Road-Client']).toBe(
      'IS-DEV/GOV/10014/Judicial-Client',
    )
  })

  it.each([
    // The service reports three bookings but only ever lists two
    ['lists fewer bookings than it reports', 3, 3],
    // A booking was removed between the two page reads
    ['changes while it is read', 4, 3],
  ])('refuses an agenda that %s', async (_, firstTotal, laterTotal) => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/Token')) {
        return fakeResponse(200, { access_token: 'token', expires_in: 3599 })
      }

      return new URL(url).searchParams.get('pageNumber') === '1'
        ? fakeResponse(200, {
            items: [booking('1/2026'), booking('2/2026')],
            total: firstTotal,
          })
        : fakeResponse(200, { items: [], total: laterTotal })
    })

    await expect(
      service.getPublishedBookings({
        courts: ['landsrettur'],
        dateFrom: new Date('2026-12-16T00:00:00Z'),
      }),
    ).rejects.toThrow('The court agenda could not be read in full')
  })
})
