import { v4 as uuid } from 'uuid'

import { NotFoundException } from '@nestjs/common'

import { CaseType, User } from '@judicial/judicial-system/types'

import { createTestingDefendantModule } from '../createTestingDefendantModule'

import { CourtService } from '../../../court'
import { LawyerRegistryService } from '../../../lawyer-registry'
import { Case, CivilClaimant } from '../../../repository'
import { DeliverResponse } from '../../models/deliver.response'

interface Then {
  result?: DeliverResponse
  error?: Error
}

type GivenWhenThen = (
  theCase: Case,
  civilClaimant: CivilClaimant,
) => Promise<Then>

describe('InternalCivilClaimantController - Deliver civil claimant spokesperson to court of appeals', () => {
  const user = { id: uuid() } as User
  const caseId = uuid()
  const civilClaimantId = uuid()
  const appealCaseNumber = '100/2026'
  const practice = 'Lögmannsstofan Prófun'

  const civilClaimant = {
    id: civilClaimantId,
    caseId,
    nationalId: uuid(),
    name: 'Brotaþoli Prófsdóttir',
    hasAppealSpokesperson: true,
    appealSpokespersonIsLawyer: true,
    appealSpokespersonNationalId: uuid(),
    appealSpokespersonName: 'Lögmaður Prófsson',
    appealSpokespersonEmail: 'logmadur@dummy.dd',
    appealSpokespersonPhoneNumber: '0000001',
    isAppealSpokespersonConfirmed: true,
  } as CivilClaimant

  const theCase = {
    id: caseId,
    type: CaseType.INDICTMENT,
    verdictAppealCase: { id: uuid(), appealCaseNumber },
  } as Case

  let mockCourtService: jest.Mocked<CourtService>
  let mockLawyerRegistryService: jest.Mocked<LawyerRegistryService>
  let givenWhenThen: GivenWhenThen

  beforeEach(async () => {
    const {
      courtService,
      lawyerRegistryService,
      internalCivilClaimantController,
    } = await createTestingDefendantModule()

    mockCourtService = courtService as jest.Mocked<CourtService>
    mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson.mockResolvedValue(
      uuid(),
    )
    mockLawyerRegistryService =
      lawyerRegistryService as jest.Mocked<LawyerRegistryService>
    mockLawyerRegistryService.getByNationalId.mockResolvedValue({
      practice,
    } as Awaited<ReturnType<LawyerRegistryService['getByNationalId']>>)

    givenWhenThen = async (theCase: Case, civilClaimant: CivilClaimant) => {
      const then = {} as Then

      try {
        then.result =
          await internalCivilClaimantController.deliverCivilClaimantSpokespersonToCourtOfAppeals(
            caseId,
            civilClaimantId,
            theCase,
            civilClaimant,
            { user },
          )
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  it('should deliver the confirmed lawyer to the court of appeals', async () => {
    const then = await givenWhenThen(theCase, civilClaimant)

    expect(mockLawyerRegistryService.getByNationalId).toHaveBeenCalledWith(
      civilClaimant.appealSpokespersonNationalId,
    )
    expect(
      mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson,
    ).toHaveBeenCalledWith(
      user,
      caseId,
      appealCaseNumber,
      {
        id: civilClaimantId,
        nationalId: civilClaimant.nationalId,
        name: civilClaimant.name,
      },
      {
        nationalId: civilClaimant.appealSpokespersonNationalId,
        name: civilClaimant.appealSpokespersonName,
        isLawyer: true,
        practice,
        phoneNumber: civilClaimant.appealSpokespersonPhoneNumber,
        email: civilClaimant.appealSpokespersonEmail,
      },
    )
    expect(then.result).toEqual({ delivered: true })
  })

  it('should deliver without a practice when the lawyer is not in the registry', async () => {
    mockLawyerRegistryService.getByNationalId.mockRejectedValueOnce(
      new NotFoundException(),
    )

    const then = await givenWhenThen(theCase, civilClaimant)

    expect(
      mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson,
    ).toHaveBeenCalledWith(
      user,
      caseId,
      appealCaseNumber,
      expect.anything(),
      expect.objectContaining({ practice: undefined }),
    )
    expect(then.result).toEqual({ delivered: true })
  })

  it('should deliver without a practice when the lawyer has no national id', async () => {
    const then = await givenWhenThen(theCase, {
      ...civilClaimant,
      appealSpokespersonNationalId: undefined,
    } as CivilClaimant)

    expect(mockLawyerRegistryService.getByNationalId).not.toHaveBeenCalled()
    expect(
      mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson,
    ).toHaveBeenCalledWith(
      user,
      caseId,
      appealCaseNumber,
      expect.anything(),
      expect.objectContaining({ nationalId: undefined, practice: undefined }),
    )
    expect(then.result).toEqual({ delivered: true })
  })

  it.each([
    [
      'there is no verdict appeal',
      { ...theCase, verdictAppealCase: undefined },
      civilClaimant,
    ],
    [
      'the appeal case has no number',
      { ...theCase, verdictAppealCase: { id: uuid() } },
      civilClaimant,
    ],
    [
      'the lawyer is not confirmed',
      theCase,
      { ...civilClaimant, isAppealSpokespersonConfirmed: false },
    ],
    [
      'the victim waived a lawyer',
      theCase,
      { ...civilClaimant, hasAppealSpokesperson: false },
    ],
    [
      'the lawyer has no name',
      theCase,
      { ...civilClaimant, appealSpokespersonName: undefined },
    ],
  ])(
    'should send nothing when %s',
    async (_, skippedCase, skippedCivilClaimant) => {
      const then = await givenWhenThen(
        skippedCase as Case,
        skippedCivilClaimant as CivilClaimant,
      )

      expect(
        mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson,
      ).not.toHaveBeenCalled()
      expect(then.result).toEqual({ delivered: true })
    },
  )

  it('should return delivered false and send nothing when the registry lookup fails', async () => {
    mockLawyerRegistryService.getByNationalId.mockRejectedValueOnce(
      new Error('Registry unavailable'),
    )

    const then = await givenWhenThen(theCase, civilClaimant)

    expect(
      mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson,
    ).not.toHaveBeenCalled()
    expect(then.result).toEqual({ delivered: false })
    expect(then.error).toBeUndefined()
  })

  it('should return delivered false when the court service fails', async () => {
    mockCourtService.updateVerdictAppealCaseWithCivilClaimantSpokesperson.mockRejectedValueOnce(
      new Error('Court service error'),
    )

    const then = await givenWhenThen(theCase, civilClaimant)

    expect(then.result).toEqual({ delivered: false })
    expect(then.error).toBeUndefined()
  })
})
