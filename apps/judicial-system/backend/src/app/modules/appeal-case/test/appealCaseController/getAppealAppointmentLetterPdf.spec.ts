import { Response } from 'express'

import { NotFoundException } from '@nestjs/common'

import { RolesGuard } from '@judicial/judicial-system/auth'
import { AppealEventType } from '@judicial/judicial-system/types'

import { createTestingAppealCaseModule } from '../createTestingAppealCaseModule'

import { createAppealAppointmentLetter } from '../../../../formatters'
import {
  courtOfAppealsAssistantRule,
  courtOfAppealsJudgeRule,
  courtOfAppealsRegistrarRule,
  publicProsecutionProsecutorRule,
  publicProsecutorStaffRule,
} from '../../../../guards'
import { CaseExistsGuard } from '../../../case/guards/caseExists.guard'
import { CaseReadGuard } from '../../../case/guards/caseRead.guard'
import { CivilClaimantExistsGuard } from '../../../defendant/guards/civilClaimantExists.guard'
import { DefendantExistsGuard } from '../../../defendant/guards/defendantExists.guard'
import {
  AppealCase,
  AppealEventLog,
  AppealSummons,
  Case,
  CivilClaimant,
  Defendant,
} from '../../../repository'
import { AppealCaseController } from '../../appealCase.controller'

jest.mock(
  '../../../../formatters/generatedPdfs/appealAppointmentLetterPdf',
  () => ({
    ...jest.requireActual(
      '../../../../formatters/generatedPdfs/appealAppointmentLetterPdf',
    ),
    createAppealAppointmentLetter: jest.fn(),
  }),
)

const confirmation = (fields: Partial<AppealEventLog>): AppealEventLog =>
  ({
    eventType: AppealEventType.ADVOCATE_CONFIRMED,
    userName: 'Some Person',
    userTitle: 'aðstoðarmaður dómara',
    created: new Date('2026-08-13'),
    ...fields,
  } as AppealEventLog)

const defendant = {
  id: 'defendant-id',
  name: 'Gervimaður Jónsson',
  isAppealDefenderConfirmed: true,
  appealDefenderName: 'Þórður Prufuson',
  appealDefenderNationalId: '0101302989',
} as Defendant

const civilClaimant = {
  id: 'civil-claimant-id',
  name: 'Jónína Jónsdóttir',
  isAppealSpokespersonConfirmed: true,
  appealSpokespersonName: 'Brynjar Sveinsson',
} as CivilClaimant

const theCase = {
  id: 'case-id',
  courtCaseNumber: 'S-4275/2025',
  court: { name: 'Héraðsdómur Reykjavíkur' },
  defendants: [defendant],
  civilClaimants: [civilClaimant],
  verdictAppealCase: {
    id: 'appeal-case-id',
    appealCaseNumber: '593/2026',
    appealEventLogs: [
      confirmation({ defendantId: defendant.id }),
      confirmation({ civilClaimantId: civilClaimant.id }),
    ],
  } as AppealCase,
} as Case

describe('AppealCaseController - get appeal appointment letter pdf', () => {
  const pdf = Buffer.from('%PDF-letter')

  let appealCaseController: AppealCaseController
  let mockGetPdf: jest.Mock
  let mockGetPractice: jest.Mock
  let mockFindSummonses: jest.Mock
  let res: Response

  beforeEach(async () => {
    const {
      appealCaseController: controller,
      lawyerRegistryService,
      appealSummonsRepositoryService,
    } = await createTestingAppealCaseModule()

    appealCaseController = controller
    mockGetPdf = createAppealAppointmentLetter as jest.Mock
    mockGetPdf.mockResolvedValue(pdf)
    mockGetPractice = lawyerRegistryService.getPracticeByNationalId as jest.Mock
    mockGetPractice.mockResolvedValue('Prufulögmenn')
    mockFindSummonses =
      appealSummonsRepositoryService.findConfirmedByAppealCaseId as jest.Mock
    mockFindSummonses.mockResolvedValue([])
    res = { end: jest.fn() } as unknown as Response
  })

  it('writes the defender letter to the response', async () => {
    await appealCaseController.getDefenderAppointmentLetterPdf(
      theCase.id,
      defendant.id,
      theCase,
      defendant,
      res,
    )

    expect(mockGetPdf).toHaveBeenCalledWith(
      expect.objectContaining({ advocateName: 'Þórður Prufuson' }),
    )
    expect(res.end).toHaveBeenCalledWith(pdf)
  })

  it('writes the spokesperson letter to the response', async () => {
    await appealCaseController.getSpokespersonAppointmentLetterPdf(
      theCase.id,
      civilClaimant.id,
      theCase,
      civilClaimant,
      res,
    )

    expect(mockGetPdf).toHaveBeenCalledWith(
      expect.objectContaining({ advocateName: 'Brynjar Sveinsson' }),
    )
    expect(res.end).toHaveBeenCalledWith(pdf)
  })

  describe("the advocate's firm", () => {
    it('puts the one the lawyer register holds on the letter', async () => {
      await appealCaseController.getDefenderAppointmentLetterPdf(
        theCase.id,
        defendant.id,
        theCase,
        defendant,
        res,
      )

      expect(mockGetPractice).toHaveBeenCalledWith('0101302989')
      expect(mockGetPdf).toHaveBeenCalledWith(
        expect.objectContaining({ advocatePractice: 'Prufulögmenn' }),
      )
    })

    // A letter is worth sending without the firm, so a lookup that fails is
    // not allowed to stop it.
    it('still writes the letter when the register lookup fails', async () => {
      mockGetPractice.mockRejectedValue(new Error('Registry unavailable'))

      await appealCaseController.getDefenderAppointmentLetterPdf(
        theCase.id,
        defendant.id,
        theCase,
        defendant,
        res,
      )

      expect(mockGetPdf).toHaveBeenCalledWith(
        expect.objectContaining({ advocatePractice: undefined }),
      )
      expect(res.end).toHaveBeenCalledWith(pdf)
    })

    // An advocate typed in by hand has no national id to find them by. The
    // registry service answers that with no firm without a lookup.
    it('asks for the firm without a national id for an advocate outside the register', async () => {
      await appealCaseController.getDefenderAppointmentLetterPdf(
        theCase.id,
        defendant.id,
        theCase,
        { ...defendant, appealDefenderNationalId: undefined } as Defendant,
        res,
      )

      expect(mockGetPractice).toHaveBeenCalledWith(undefined)
      expect(res.end).toHaveBeenCalledWith(pdf)
    })
  })

  // The summonses are not on the case payload, so the letter has to fetch
  // them - through the appeal they belong to.
  it('dates the appeal by the summons issued against the defendant', async () => {
    mockFindSummonses.mockResolvedValue([
      {
        confirmedDate: new Date('2026-07-08'),
        defendants: [{ defendantId: defendant.id }],
      } as AppealSummons,
    ])

    await appealCaseController.getDefenderAppointmentLetterPdf(
      theCase.id,
      defendant.id,
      theCase,
      defendant,
      res,
    )

    expect(mockFindSummonses).toHaveBeenCalledWith('appeal-case-id')
    expect(mockGetPdf).toHaveBeenCalledWith(
      expect.objectContaining({ appealSummonsDate: new Date('2026-07-08') }),
    )
  })

  // The screen only offers the row for a confirmed advocate, but the route is
  // a link anyone with the case open can follow.
  it('refuses when there is no letter to write', async () => {
    await expect(
      appealCaseController.getDefenderAppointmentLetterPdf(
        theCase.id,
        defendant.id,
        theCase,
        { ...defendant, isAppealDefenderConfirmed: false } as Defendant,
        res,
      ),
    ).rejects.toBeInstanceOf(NotFoundException)

    expect(res.end).not.toHaveBeenCalled()
  })
})

// The route it was modelled on - the verdict service certificate - carries no
// court of appeals rule at all, so getting this wrong would be invisible: the
// specs above call the handler directly and never consult a guard. The
// advocate the letter appoints reads it through the limited access route, not
// this one.
describe('AppealCaseController - appointment letter access', () => {
  describe.each([
    [
      'defender',
      AppealCaseController.prototype.getDefenderAppointmentLetterPdf,
      DefendantExistsGuard,
    ],
    [
      'spokesperson',
      AppealCaseController.prototype.getSpokespersonAppointmentLetterPdf,
      CivilClaimantExistsGuard,
    ],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ])('the %s letter', (_name, handler, partyGuard: any) => {
    it('is open to the court of appeals and the public prosecution office, and nobody else', () => {
      const rules = Reflect.getMetadata('roles-rules', handler)

      expect(rules).toEqual([
        courtOfAppealsJudgeRule,
        courtOfAppealsRegistrarRule,
        courtOfAppealsAssistantRule,
        publicProsecutorStaffRule,
        publicProsecutionProsecutorRule,
      ])
    })

    it('resolves the case and the party, and checks read access', () => {
      expect(Reflect.getMetadata('__guards__', handler)).toEqual([
        CaseExistsGuard,
        RolesGuard,
        CaseReadGuard,
        partyGuard,
      ])
    })
  })
})

