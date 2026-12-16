import subDays from 'date-fns/subDays'
import { v4 as uuid } from 'uuid'

import {
  DefendantEventType,
  ServiceRequirement,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { createTestingCaseModule } from './createTestingCaseModule'

import {
  AppealVerdict,
  Case,
  CaseRepositoryService,
  Defendant,
  DefendantEventLog,
} from '../../repository'
import { InternalCaseService } from '../internalCase.service'

describe('InternalCaseService - getIndictmentCaseDefendantsWithExpiredAppealVerdictAppealDeadline', () => {
  let internalCaseService: InternalCaseService
  let mockCaseRepositoryService: CaseRepositoryService

  beforeEach(async () => {
    const { internalCaseService: service, caseRepositoryService } =
      await createTestingCaseModule()

    internalCaseService = service
    mockCaseRepositoryService = caseRepositoryService
  })

  const appealVerdict = ({
    created = subDays(new Date(), 70),
    serviceDate = subDays(new Date(), 60),
  }: { created?: Date; serviceDate?: Date } = {}): AppealVerdict =>
    ({
      id: uuid(),
      created,
      serviceDate,
      serviceRequirement: ServiceRequirement.REQUIRED,
      serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
    } as AppealVerdict)

  const deliveredEvent = (created: Date): DefendantEventLog =>
    ({
      eventType:
        DefendantEventType.APPEAL_VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE,
      created,
    } as DefendantEventLog)

  const getDefendants = async (
    verdict: AppealVerdict,
    eventLogs: DefendantEventLog[],
  ) => {
    const defendant = {
      id: uuid(),
      appealVerdicts: [verdict],
      eventLogs,
    } as Defendant
    const theCase = { id: uuid(), defendants: [defendant] } as Case

    const mockFindCases =
      mockCaseRepositoryService.findIndictmentCasesForAppealVerdictServiceCertificateCheck as jest.Mock
    mockFindCases.mockResolvedValue([theCase])

    const result =
      await internalCaseService.getIndictmentCaseDefendantsWithExpiredAppealVerdictAppealDeadline()

    return { result, theCase, defendant }
  }

  it('includes a served defendant past the deadline with the court of appeals verdict', async () => {
    const verdict = appealVerdict()

    const { result, theCase, defendant } = await getDefendants(verdict, [
      // A district court certificate says nothing about this verdict
      {
        eventType:
          DefendantEventType.VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE,
        created: subDays(new Date(), 1),
      } as DefendantEventLog,
    ])

    expect(result).toEqual([{ theCase, defendant, appealVerdict: verdict }])
  })

  it('excludes a defendant still inside the deadline', async () => {
    const { result } = await getDefendants(
      appealVerdict({
        created: subDays(new Date(), 5),
        serviceDate: subDays(new Date(), 3),
      }),
      [],
    )

    expect(result).toEqual([])
  })

  it('excludes a defendant whose certificate was already delivered', async () => {
    const { result } = await getDefendants(appealVerdict(), [
      deliveredEvent(subDays(new Date(), 1)),
    ])

    expect(result).toEqual([])
  })
})
