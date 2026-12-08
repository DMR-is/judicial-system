import { getAppealJudgesLine } from './verdictServiceCertificatePdf'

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
