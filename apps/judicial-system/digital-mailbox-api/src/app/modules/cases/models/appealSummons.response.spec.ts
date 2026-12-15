import {
  DefenderChoice,
  Institution,
  User,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { InternalCaseResponse } from './internal/internalCase.response'
import {
  AppealSummonsCounselType,
  AppealSummonsRecipientRole,
  AppealSummonsResponse,
} from './appealSummons.response'

const court = {
  name: 'Landsréttur',
  address: 'Reykjavík',
} as Institution
// The district court round is prosecuted by a police office; the appeal is
// argued by the public prosecutor's office.
const prosecutorsOffice = {
  name: 'Police Prosecutors Office',
} as Institution
const prosecutor = {
  name: 'District Prosecutor Name',
  institution: prosecutorsOffice,
} as User
const publicProsecutorsOffice = {
  name: 'Ríkissaksóknari',
} as Institution
const appealProsecutor = {
  name: 'Appeal Prosecutor Name',
  institution: publicProsecutorsOffice,
} as User
const indictmentReviewer = {
  name: 'Reviewer Name',
  institution: publicProsecutorsOffice,
} as User

const baseCase = (): InternalCaseResponse => ({
  id: 'case-id',
  courtCaseNumber: 'S-1234/2026',
  defendants: [
    {
      id: 'defendant-id',
      nationalId: '0000000000',
      name: 'Gervimaður',
    },
  ],
  civilClaimants: [
    {
      id: 'claimant-id',
      nationalId: '1111111111',
      name: 'Kröfuhafi',
    },
  ],
  court,
  prosecutorsOffice,
  prosecutor,
  appealProsecutor,
  indictmentReviewer,
  verdictAppealCase: {
    id: 'appeal-case-id',
    appealCaseNumber: '1/2026',
    appealSummonses: [
      {
        id: 'summons-id',
        created: new Date('2026-01-01'),
        services: [
          {
            id: 'defendant-service-id',
            created: new Date('2026-01-02'),
            defendantId: 'defendant-id',
            sentToServiceDate: new Date('2026-01-02'),
            externalPoliceDocumentId: 'police-doc-id',
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
          },
          {
            id: 'claimant-service-id',
            created: new Date('2026-01-03'),
            civilClaimantId: 'claimant-id',
            sentToServiceDate: new Date('2026-01-03'),
            externalPoliceDocumentId: 'police-doc-id-2',
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
          },
        ],
      },
    ],
  },
})

describe('AppealSummonsResponse.fromInternalCaseResponse', () => {
  it('returns null when the national id has no appeal summons service', () => {
    const internalCase = baseCase()
    internalCase.verdictAppealCase = {
      id: 'appeal-case-id',
      appealCaseNumber: '1/2026',
      appealSummonses: [],
    }

    expect(
      AppealSummonsResponse.fromInternalCaseResponse(
        internalCase,
        '0000000000',
        'is',
      ),
    ).toBeNull()
  })

  it('maps a served appeal summons for a defendant', () => {
    const response = AppealSummonsResponse.fromInternalCaseResponse(
      baseCase(),
      '0000000000',
      'is',
    )

    expect(response?.caseId).toBe('case-id')
    expect(response?.data.title).toBe('Áfrýjunarstefna')
    expect(response?.data.hasBeenServed).toBe(true)
    expect(response?.data.counselType).toBe(AppealSummonsCounselType.DEFENDER)
    expect(response?.data.recipientRole).toBe(
      AppealSummonsRecipientRole.DEFENDANT,
    )
    expect(response?.data.groups[0].label).toBe('Málsnúmer 1/2026')
    expect(response?.data.groups[0].items).toEqual([
      { label: 'Dagsetning', value: '2. jan. 2026' },
      { label: 'Embætti', value: 'Ríkissaksóknari' },
      { label: 'Ákærandi', value: 'Appeal Prosecutor Name' },
      { label: 'Ákærði', value: 'Gervimaður' },
    ])
    expect(response?.counselInfo?.canEdit).toBe(true)
  })

  it.each([
    {
      when: 'the reviewer until an appeal prosecutor is assigned',
      appealProsecutor: null,
      indictmentReviewer,
      institution: 'Ríkissaksóknari',
      name: 'Reviewer Name',
    },
    {
      when: 'the office alone, not the district prosecutor, when no one is set',
      appealProsecutor: null,
      indictmentReviewer: null,
      institution: 'Ríkissaksóknari',
      name: 'Ekki skráð',
    },
  ])(
    'shows $when as the prosecution side',
    ({ appealProsecutor, indictmentReviewer, institution, name }) => {
      const response = AppealSummonsResponse.fromInternalCaseResponse(
        { ...baseCase(), appealProsecutor, indictmentReviewer },
        '0000000000',
        'is',
      )

      expect(response?.data.groups[0].items).toEqual(
        expect.arrayContaining([
          { label: 'Embætti', value: institution },
          { label: 'Ákærandi', value: name },
        ]),
      )
    },
  )

  it('uses the district court case number until the appeal case number is set', () => {
    const internalCase = baseCase()
    if (!internalCase.verdictAppealCase) {
      throw new Error('expected verdict appeal case in fixture')
    }
    internalCase.verdictAppealCase.appealCaseNumber = undefined

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.data.groups[0].label).toBe('Málsnúmer S-1234/2026')
  })

  it('shows the case number as not registered when neither number is set', () => {
    const internalCase = baseCase()
    if (!internalCase.verdictAppealCase) {
      throw new Error('expected verdict appeal case in fixture')
    }
    internalCase.verdictAppealCase.appealCaseNumber = undefined
    internalCase.courtCaseNumber = undefined

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.data.groups[0].label).toBe('Málsnúmer Ekki skráð')
  })

  it('maps a served appeal summons for a civil claimant', () => {
    const response = AppealSummonsResponse.fromInternalCaseResponse(
      baseCase(),
      '1111111111',
      'is',
    )

    expect(response?.data.counselType).toBe(
      AppealSummonsCounselType.SPOKESPERSON,
    )
    expect(response?.data.recipientRole).toBe(
      AppealSummonsRecipientRole.CIVIL_CLAIMANT,
    )
    expect(response?.data.groups[0].items).toContainEqual({
      label: 'Einkaréttarkröfuhafi',
      value: 'Kröfuhafi',
    })
    expect(response?.data.appealSummonsInfoText).toContain(
      'tekið til meðferðar fyrir Landsrétti',
    )
  })

  it('exposes a waived counsel choice for a defendant', () => {
    const internalCase = baseCase()
    const defendant = internalCase.defendants?.[0]
    if (!defendant) {
      throw new Error('expected defendant in fixture')
    }
    defendant.requestedAppealDefenderChoice = DefenderChoice.WAIVE

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.data.hasChosenCounsel).toBe(true)
    expect(response?.counselInfo).toEqual({
      defenderChoice: DefenderChoice.WAIVE,
      defenderName: undefined,
      canEdit: false,
      courtContactInfo:
        'Vinsamlegast hafið samband við dómstól til að breyta verjanda vali',
    })
  })

  it('exposes a chosen appeal spokesperson for a civil claimant', () => {
    const internalCase = baseCase()
    const civilClaimant = internalCase.civilClaimants?.[0]
    if (!civilClaimant) {
      throw new Error('expected civil claimant in fixture')
    }

    civilClaimant.hasAppealSpokesperson = true
    civilClaimant.appealSpokespersonNationalId = '2222222222'
    civilClaimant.appealSpokespersonName = 'Lára Lögmann'

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '1111111111',
      'is',
    )

    expect(response?.counselInfo).toEqual({
      defenderChoice: DefenderChoice.CHOOSE,
      defenderName: 'Lára Lögmann',
      canEdit: false,
      courtContactInfo:
        'Vinsamlegast hafið samband við dómstól til að breyta vali á réttargæslumanni',
    })
  })

  it('returns null when the service has no external police document id', () => {
    const internalCase = baseCase()
    const service =
      internalCase.verdictAppealCase?.appealSummonses?.[0]?.services?.[0]
    if (!service) {
      throw new Error('expected appeal summons service in fixture')
    }
    service.externalPoliceDocumentId = undefined

    expect(
      AppealSummonsResponse.fromInternalCaseResponse(
        internalCase,
        '0000000000',
        'is',
      ),
    ).toBeNull()
  })

  it('exposes an editable counselInfo before the defendant picks', () => {
    const response = AppealSummonsResponse.fromInternalCaseResponse(
      baseCase(),
      '0000000000',
      'is',
    )

    expect(response?.data.hasChosenCounsel).toBe(false)
    expect(response?.counselInfo).toEqual({
      defenderChoice: undefined,
      defenderName: undefined,
      canEdit: true,
      courtContactInfo: undefined,
    })
  })

  it('locks counselInfo when appeal defender is confirmed without a choice', () => {
    const internalCase = baseCase()
    const defendant = internalCase.defendants?.[0]
    if (!defendant) {
      throw new Error('expected defendant in fixture')
    }
    defendant.isAppealDefenderConfirmed = true

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.counselInfo?.defenderChoice).toBeUndefined()
    expect(response?.counselInfo?.canEdit).toBe(false)
  })

  it('exposes a chosen requested appeal defender for a defendant', () => {
    const internalCase = baseCase()
    const defendant = internalCase.defendants?.[0]
    if (!defendant) {
      throw new Error('expected defendant in fixture')
    }
    defendant.requestedAppealDefenderChoice = DefenderChoice.CHOOSE
    defendant.requestedAppealDefenderNationalId = '2222222222'
    defendant.requestedAppealDefenderName = 'Lára Lögmann'

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.counselInfo).toEqual({
      defenderChoice: DefenderChoice.CHOOSE,
      defenderName: 'Lára Lögmann',
      canEdit: false,
      courtContactInfo:
        'Vinsamlegast hafið samband við dómstól til að breyta verjanda vali',
    })
  })

  it('keeps counsel editable when only settled appeal defender fields are set', () => {
    const internalCase = baseCase()
    const defendant = internalCase.defendants?.[0]
    if (!defendant) {
      throw new Error('expected defendant in fixture')
    }
    defendant.appealDefenderName = 'Court Defender'
    defendant.appealDefenderNationalId = '3333333333'
    defendant.isAppealDefenderWaived = false

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '0000000000',
      'is',
    )

    expect(response?.data.hasChosenCounsel).toBe(false)
    expect(response?.counselInfo).toEqual({
      defenderChoice: undefined,
      defenderName: undefined,
      canEdit: true,
      courtContactInfo: undefined,
    })
  })

  it('infers a waived spokesperson when hasAppealSpokesperson is false', () => {
    const internalCase = baseCase()
    // Civil-claimant mailbox payload has no defendants.
    internalCase.defendants = undefined
    const civilClaimant = internalCase.civilClaimants?.[0]
    if (!civilClaimant) {
      throw new Error('expected civil claimant in fixture')
    }
    civilClaimant.hasAppealSpokesperson = false
    civilClaimant.appealSpokespersonNationalId = undefined

    const response = AppealSummonsResponse.fromInternalCaseResponse(
      internalCase,
      '1111111111',
      'is',
    )

    expect(response?.data.hasChosenCounsel).toBe(true)
    expect(response?.counselInfo?.defenderChoice).toBe(DefenderChoice.WAIVE)
    expect(response?.counselInfo?.canEdit).toBe(false)
  })

  it('maps English locale strings for a defendant summons', () => {
    const response = AppealSummonsResponse.fromInternalCaseResponse(
      baseCase(),
      '0000000000',
      'en',
    )

    expect(response?.data.title).toBe('Appeal summons')
    expect(response?.data.groups[0].items).toContainEqual({
      label: 'Prosecutor',
      value: 'Appeal Prosecutor Name',
    })
    expect(response?.data.appealSummonsInfoText).toContain(
      'heard by the Court of Appeal',
    )
  })
})
