import { getLatestDate } from './dateHelpers'

describe('getLatestDate', () => {
  it.each([
    ['no dates', [], undefined],
    ['only missing dates', [null, undefined], undefined],
    [
      'the later of two dates, whatever their order',
      ['2026-05-20T10:00:00.000Z', '2026-05-18T10:00:00.000Z'],
      '2026-05-20T10:00:00.000Z',
    ],
    [
      'the latest date among missing ones',
      [null, '2026-05-18T10:00:00.000Z', undefined, '2026-05-19T09:30:00.000Z'],
      '2026-05-19T09:30:00.000Z',
    ],
  ])('gives %s', (_name, dates, expected) => {
    expect(getLatestDate(dates)?.toISOString()).toBe(expected)
  })
})
