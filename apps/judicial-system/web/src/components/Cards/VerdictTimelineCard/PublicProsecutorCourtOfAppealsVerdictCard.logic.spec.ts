import addDays from 'date-fns/addDays'

import { formatDate } from '@judicial/judicial-system/formatters'
import {
  AppealCaseState,
  AppealEventType,
  AppealVerdictReviewDecision,
  ServiceRequirement,
  UserRole,
  VerdictAppealDecision,
  VerdictServiceStatus,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  canSendCourtOfAppealsVerdictToPrisonAdmin,
  getPublicProsecutorCourtOfAppealsVerdictItems,
  isCourtOfAppealsVerdictServed,
} from './PublicProsecutorCourtOfAppealsVerdictCard.logic'

const withAppealVerdict = (
  appealVerdict: Partial<{
    serviceRequirement: ServiceRequirement
    serviceStatus: VerdictServiceStatus
    serviceDate: string
    appealDecision: VerdictAppealDecision
    serviceDecisionConfirmedDate: string
    externalPoliceDocumentId: string
    appealDate: string
  }>,
) => ({ appealVerdicts: [{ id: 'appeal_verdict_id', ...appealVerdict }] })

describe('isCourtOfAppealsVerdictServed', () => {
  it('is true for a required service the police completed', () => {
    expect(
      isCourtOfAppealsVerdictServed(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceStatus: VerdictServiceStatus.IN_PERSON,
          serviceDate: new Date().toISOString(),
        }),
      ),
    ).toBe(true)
  })

  it.each([
    ['no verdict row', {}],
    [
      'a decision not sent yet',
      withAppealVerdict({ serviceRequirement: ServiceRequirement.REQUIRED }),
    ],
    [
      'a failed service',
      withAppealVerdict({
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceStatus: VerdictServiceStatus.FAILED,
        serviceDate: new Date().toISOString(),
      }),
    ],
    [
      'a verdict that needs no service',
      withAppealVerdict({
        serviceRequirement: ServiceRequirement.NOT_REQUIRED,
      }),
    ],
  ])('is false for %s', (_, defendant) => {
    expect(isCourtOfAppealsVerdictServed(defendant)).toBe(false)
  })
})

describe('canSendCourtOfAppealsVerdictToPrisonAdmin', () => {
  // The court of appeals verdict counts for the defendant: the verdict appeal
  // is completed and the defendant stands as its appellant.
  const workingCase = {
    verdictAppealCase: {
      id: 'verdict_appeal_case_id',
      appealState: AppealCaseState.COMPLETED,
      appealEventLogs: [
        {
          id: 'appealed_event_id',
          created: addDays(new Date(), -30).toISOString(),
          eventType: AppealEventType.APPEALED,
          defendantId: 'defendant_id',
          userRole: UserRole.DEFENDER,
        },
      ],
    },
  }

  const served = withAppealVerdict({
    serviceRequirement: ServiceRequirement.REQUIRED,
    serviceStatus: VerdictServiceStatus.IN_PERSON,
    serviceDate: new Date().toISOString(),
  })

  const decided = {
    appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
  }

  type DefendantFields = Omit<
    Parameters<typeof canSendCourtOfAppealsVerdictToPrisonAdmin>[1],
    'id'
  >

  const canSend = (defendant: DefendantFields) =>
    canSendCourtOfAppealsVerdictToPrisonAdmin(workingCase, {
      id: 'defendant_id',
      ...defendant,
    })

  it('is true once the public prosecution has accepted the verdict', () => {
    expect(canSend(decided)).toBe(true)
  })

  // Leave to appeal to the Supreme Court keeps the verdict from enforcement,
  // whether or not it has been served on the defendant.
  it.each([
    ['not served', {}],
    ['served', served],
  ])(
    'is false while the public prosecution wants leave to appeal a verdict %s',
    (_, defendant) => {
      expect(
        canSend({
          ...defendant,
          appealVerdictReviewDecision:
            AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
        }),
      ).toBe(false)
    },
  )

  it('is true once the verdict is served, before any position is taken', () => {
    expect(canSend(served)).toBe(true)
  })

  it.each([
    ['nothing has happened yet', {}],
    [
      'the verdict is sent for service but not served',
      withAppealVerdict({ serviceRequirement: ServiceRequirement.REQUIRED }),
    ],
    [
      'the service failed',
      withAppealVerdict({
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceStatus: VerdictServiceStatus.FAILED,
        serviceDate: new Date().toISOString(),
      }),
    ],
    [
      'the verdict needs no service',
      withAppealVerdict({
        serviceRequirement: ServiceRequirement.NOT_REQUIRED,
        serviceDecisionConfirmedDate: new Date().toISOString(),
      }),
    ],
  ])('is false while %s', (_, defendant) => {
    expect(canSend(defendant)).toBe(false)
  })

  it.each<[string, DefendantFields]>([
    ['already sent', { isSentToPrisonAdmin: true }],
    ['closed without enforcement', { isClosedWithoutEnforcement: true }],
    [
      'asking for leave to appeal',
      { verdict: { id: 'verdict_id', defendantHasRequestedAppeal: true } },
    ],
    [
      'whose verdict is appealed to the supreme court',
      withAppealVerdict({ appealDate: '2026-11-01T10:00:00.000Z' }),
    ],
    [
      'acquitted on the court of appeals verdict',
      {
        appealVerdicts: [
          {
            id: 'appeal_verdict_id',
            isAcquittedByPublicProsecutionOffice: true,
          },
        ],
      },
    ],
  ])('is false for a defendant %s', (_, guard) => {
    expect(canSend({ ...decided, ...guard })).toBe(false)
    expect(
      canSend({
        ...served,
        ...guard,
        appealVerdicts: [
          { ...served.appealVerdicts[0], ...guard.appealVerdicts?.[0] },
        ],
      }),
    ).toBe(false)
  })

  // The acquittal is read off the verdict that counts: one recorded on the
  // district court verdict before the appeal no longer stands in the way.
  it('ignores an acquittal recorded on the district court verdict', () => {
    expect(
      canSend({
        ...decided,
        verdict: {
          id: 'verdict_id',
          isAcquittedByPublicProsecutionOffice: true,
        },
      }),
    ).toBe(true)
  })
})

describe('getPublicProsecutorCourtOfAppealsVerdictItems', () => {
  const deadline = addDays(new Date(), 10)
  const serviceDecisionConfirmedDate = new Date().toISOString()

  it('shows the prosecution appeal deadline', () => {
    expect(getPublicProsecutorCourtOfAppealsVerdictItems({}, deadline)).toEqual(
      [{ text: `Áfrýjunarfrestur ákæruvalds: ${formatDate(deadline)}` }],
    )
  })

  it('shows the service decision once the office has confirmed it', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceDecisionConfirmedDate,
        }),
        deadline,
      ),
    ).toEqual([
      { text: `Áfrýjunarfrestur ákæruvalds: ${formatDate(deadline)}` },
      { text: 'Birta skal dómfellda dóminn' },
    ])
  })

  it('does not show the service decision to other viewers', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceDecisionConfirmedDate,
        }),
        deadline,
        false,
      ),
    ).toEqual([
      { text: `Áfrýjunarfrestur ákæruvalds: ${formatDate(deadline)}` },
    ])
  })

  it('does not show a service decision that is still a draft', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({ serviceRequirement: ServiceRequirement.REQUIRED }),
        deadline,
      ),
    ).toEqual([
      { text: `Áfrýjunarfrestur ákæruvalds: ${formatDate(deadline)}` },
    ])
  })

  it('does not show a draft stance of a defendant present at the ruling', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.NOT_APPLICABLE,
          appealDecision: VerdictAppealDecision.ACCEPT,
        }),
        undefined,
      ),
    ).toEqual([])
  })

  it('shows the stance the police reported at service', () => {
    const serviceDate = new Date().toISOString()

    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceStatus: VerdictServiceStatus.IN_PERSON,
          serviceDate,
          externalPoliceDocumentId: 'police_document_id',
          appealDecision: VerdictAppealDecision.POSTPONE,
        }),
        undefined,
      ),
    ).toEqual([
      { text: `Dómur birtur ${formatDate(serviceDate)}` },
      { text: 'Afstaða dómfellda: Tekur áfrýjunarfrest' },
    ])
  })

  it('shows when the verdict was served', () => {
    const serviceDate = new Date().toISOString()

    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceStatus: VerdictServiceStatus.IN_PERSON,
          serviceDate,
          serviceDecisionConfirmedDate,
        }),
        undefined,
      ),
    ).toEqual([
      { text: 'Birta skal dómfellda dóminn' },
      { text: `Dómur birtur ${formatDate(serviceDate)}` },
    ])
  })

  it('does not show a failed service as served', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceStatus: VerdictServiceStatus.FAILED,
          serviceDate: new Date().toISOString(),
          serviceDecisionConfirmedDate,
        }),
        undefined,
      ),
    ).toEqual([{ text: 'Birta skal dómfellda dóminn' }])
  })

  it('shows the confirmed stance of a defendant present at the ruling', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({
          serviceRequirement: ServiceRequirement.NOT_APPLICABLE,
          appealDecision: VerdictAppealDecision.ACCEPT,
          serviceDecisionConfirmedDate,
        }),
        undefined,
      ),
    ).toEqual([
      { text: 'Dómfelldi var viðstaddur dómsuppkvaðningu' },
      { text: 'Afstaða dómfellda: Unir dómi' },
    ])
  })

  it('shows nothing without a deadline or enforcement', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems({}, undefined),
    ).toEqual([])
  })

  it('shows when the verdict was marked as appealed to the supreme court', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        withAppealVerdict({ appealDate: '2026-11-01T10:00:00.000Z' }),
        undefined,
      ),
    ).toEqual([{ text: 'Áfrýjað til Hæstaréttar 01.11.2026' }])
  })

  it('shows when the verdict was sent for enforcement', () => {
    const sentToPrisonAdminDate = new Date().toISOString()

    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        { isSentToPrisonAdmin: true, sentToPrisonAdminDate },
        deadline,
      ),
    ).toContainEqual({
      text: `Sent til fullnustu ${formatDate(sentToPrisonAdminDate)}`,
    })
  })

  it('shows when the case was closed without enforcement', () => {
    const closedWithoutEnforcementDate = new Date().toISOString()

    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        { isClosedWithoutEnforcement: true, closedWithoutEnforcementDate },
        deadline,
      ),
    ).toContainEqual({
      text: `Máli lokið án fullnustu ${formatDate(
        closedWithoutEnforcementDate,
      )}`,
    })
  })

  it('leaves out a sent date the defendant was revoked from', () => {
    expect(
      getPublicProsecutorCourtOfAppealsVerdictItems(
        {
          isSentToPrisonAdmin: false,
          sentToPrisonAdminDate: new Date().toISOString(),
        },
        undefined,
      ),
    ).toEqual([])
  })
})
