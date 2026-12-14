import { getServedDetails } from './ServiceStatusBanner.logic'

describe('getServedDetails', () => {
  it('lists who served the document and the police comment', () => {
    expect(getServedDetails('Lögreglumaður 1', 'Afhent á vinnustað')).toEqual([
      'Birtingaraðili: Lögreglumaður 1',
      'Athugasemd: Afhent á vinnustað',
    ])
  })

  it('leaves out blank values', () => {
    expect(getServedDetails('  ', null)).toEqual([])
    expect(getServedDetails(undefined, ' Afhent ')).toEqual([
      'Athugasemd: Afhent',
    ])
  })
})
