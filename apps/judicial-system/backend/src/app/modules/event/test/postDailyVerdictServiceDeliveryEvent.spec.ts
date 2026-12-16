import fetch from 'isomorphic-fetch'

import type { Logger } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import { eventModuleConfig } from '../event.config'
import { EventService } from '../event.service'

jest.mock('isomorphic-fetch')

describe('EventService - postDailyVerdictServiceDeliveryEvent', () => {
  it('marks the court of appeals certificates so they can be told apart from the district court ones', async () => {
    const mockFetch = fetch as jest.Mock
    mockFetch.mockResolvedValue({ ok: true })

    const eventService = new EventService(
      { url: 'https://events.dummy.dd' } as ConfigType<
        typeof eventModuleConfig
      >,
      { error: jest.fn() } as unknown as Logger,
    )

    await eventService.postDailyVerdictServiceDeliveryEvent([
      {
        caseId: 'case-1',
        defendantId: 'defendant-1',
        delivered: true,
        isAppealVerdict: false,
      },
      {
        caseId: 'case-1',
        defendantId: 'defendant-1',
        delivered: true,
        isAppealVerdict: true,
      },
      {
        caseId: 'case-2',
        defendantId: 'defendant-2',
        delivered: false,
        isAppealVerdict: true,
      },
    ])

    const text = JSON.parse(mockFetch.mock.calls[0][1].body).blocks[0].text.text

    expect(text).toContain(
      'Alls 2 birtingarvottorð send í LÖKE: \n>Dómfelldi: defendant-1, Mál: case-1\n>Dómfelldi: defendant-1, Mál: case-1 (Landsréttur)',
    )
    expect(text).toContain(
      'Tókst ekki að senda 1 birtingarvottorð í LÖKE: \n>Dómfelldi: defendant-2, Mál: case-2 (Landsréttur)',
    )
  })
})
