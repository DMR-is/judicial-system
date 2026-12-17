import { createIntl } from 'react-intl'

import {
  CaseType,
  SessionArrangements,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { getDefendantAppealAnnouncement } from './AppealSections.logic'

describe('getDefendantAppealAnnouncement', () => {
  const { formatMessage } = createIntl({ locale: 'is', onError: jest.fn() })

  it('names the defendant in a whole sentence', () => {
    expect(
      getDefendantAppealAnnouncement(
        formatMessage,
        { type: CaseType.SEARCH_WARRANT },
        'Jón Jónsson',
      ),
    ).toBe(
      'Varnaraðili Jón Jónsson lýsir því yfir að hann kæri úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi.',
    )
  })

  it('keeps the alternative claim of a custody case', () => {
    expect(
      getDefendantAppealAnnouncement(
        formatMessage,
        { type: CaseType.CUSTODY },
        'Jón Jónsson',
      ),
    ).toBe(
      'Varnaraðili Jón Jónsson lýsir því yfir að hann kæri úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi, en til vara að gæsluvarðhaldi verði markaður skemmri tími/ honum verði gert að sæta farbanni í stað gæsluvarðahalds.',
    )
  })

  it('leaves the name out when the defendant has none', () => {
    expect(
      getDefendantAppealAnnouncement(
        formatMessage,
        { type: CaseType.SEARCH_WARRANT },
        ' ',
      ),
    ).toBe(
      'Varnaraðili lýsir því yfir að hann kæri úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi.',
    )
  })

  it('speaks for the spokesperson when one stands in for the defendant', () => {
    expect(
      getDefendantAppealAnnouncement(
        formatMessage,
        {
          type: CaseType.CUSTODY,
          sessionArrangements: SessionArrangements.ALL_PRESENT_SPOKESPERSON,
        },
        'Jón Jónsson',
      ),
    ).toBe(
      'Talsmaður varnaraðila kærir úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi.',
    )
  })
})
