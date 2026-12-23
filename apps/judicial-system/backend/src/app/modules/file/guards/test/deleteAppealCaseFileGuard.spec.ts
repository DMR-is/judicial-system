import { v4 as uuid } from 'uuid'

import {
  ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common'

import {
  AppealCaseState,
  AppealEventType,
  CaseFileCategory,
  courtOfAppealsRoles,
  districtCourtRoles,
  InstitutionType,
  partyAppealFileCategories,
  prosecutionAppealFileCategories,
  prosecutionVerdictAppealCaseFileCategories,
  UserRole,
  verdictAppealAdditionalFileCategories,
} from '@judicial/judicial-system/types'

import { DeleteAppealCaseFileGuard } from '../deleteAppealCaseFile.guard'

interface Then {
  result: boolean
  error: Error
}

type GivenWhenThen = () => Then

describe('Delete Appeal Case File Guard', () => {
  const mockRequest = jest.fn()
  const appealProsecutorId = uuid()
  let givenWhenThen: GivenWhenThen

  beforeEach(() => {
    givenWhenThen = (): Then => {
      const guard = new DeleteAppealCaseFileGuard()
      const then = {} as Then

      try {
        then.result = guard.canActivate({
          switchToHttp: () => ({ getRequest: mockRequest }),
        } as unknown as ExecutionContext)
      } catch (error) {
        then.error = error as Error
      }

      return then
    }
  })

  describe.each(partyAppealFileCategories)(
    'appeal case file of category %s',
    (category) => {
      describe('the court of appeals has not registered its case number', () => {
        let then: Then

        beforeEach(() => {
          mockRequest.mockImplementationOnce(() => ({
            user: { currentUser: { id: appealProsecutorId } },
            case: { appealProsecutorId, appealCase: { id: uuid() } },
            caseFile: { category },
          }))

          then = givenWhenThen()
        })

        it('should activate', () => {
          expect(then.result).toBe(true)
        })
      })

      describe('the court of appeals has registered its case number', () => {
        let then: Then

        beforeEach(() => {
          mockRequest.mockImplementationOnce(() => ({
            user: { currentUser: { id: appealProsecutorId } },
            case: {
              appealProsecutorId,
              appealCase: { id: uuid(), appealCaseNumber: '1/2025' },
            },
            caseFile: { category },
          }))

          then = givenWhenThen()
        })

        it('should throw ForbiddenException', () => {
          expect(then.error).toBeInstanceOf(ForbiddenException)
          expect(then.error.message).toBe(
            'Forbidden when the court of appeals has registered its case number',
          )
        })
      })
    },
  )

  describe.each(
    Object.values(CaseFileCategory).filter(
      (category) =>
        !partyAppealFileCategories.includes(category) &&
        !prosecutionVerdictAppealCaseFileCategories.includes(category) &&
        !verdictAppealAdditionalFileCategories.includes(category) &&
        category !== CaseFileCategory.VERDICT_APPEAL_RULING &&
        category !== CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE &&
        category !== CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT &&
        category !==
          CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
    ),
  )('other case file category %s', (category) => {
    let then: Then

    beforeEach(() => {
      mockRequest.mockImplementationOnce(() => ({
        case: { appealCase: { id: uuid(), appealCaseNumber: '1/2025' } },
        caseFile: { category },
      }))

      then = givenWhenThen()
    })

    it('should activate', () => {
      expect(then.result).toBe(true)
    })
  })

  describe('district court verdict appeal case file', () => {
    const request = (
      role: UserRole,
      type: InstitutionType,
      verdictAppealCase: unknown,
    ) => ({
      user: { currentUser: { role, institution: { type } } },
      case: { verdictAppealCase },
      caseFile: {
        category: CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE,
      },
    })
    const openAppeal = {
      id: uuid(),
      appealState: AppealCaseState.RECEIVED,
      appealCaseNumber: '1/2025',
      sentAppealSummonses: [{ id: uuid() }],
    }

    describe.each(districtCourtRoles)('role %s', (role) => {
      it('should activate while the verdict appeal is open', () => {
        mockRequest.mockImplementationOnce(() =>
          request(role, InstitutionType.DISTRICT_COURT, openAppeal),
        )

        const then = givenWhenThen()

        expect(then.result).toBe(true)
      })

      it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
        'should throw ForbiddenException when the verdict appeal is %s',
        (appealState) => {
          mockRequest.mockImplementationOnce(() =>
            request(role, InstitutionType.DISTRICT_COURT, {
              ...openAppeal,
              appealState,
            }),
          )

          const then = givenWhenThen()

          expect(then.error).toBeInstanceOf(ForbiddenException)
          expect(then.error.message).toBe(
            'Forbidden when the verdict appeal is completed or withdrawn',
          )
        },
      )
    })

    it.each([
      [
        UserRole.PUBLIC_PROSECUTOR_STAFF,
        InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
      ],
      [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS],
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
    ])('should throw ForbiddenException for role %s', (role, type) => {
      mockRequest.mockImplementationOnce(() => request(role, type, openAppeal))

      const then = givenWhenThen()

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(then.error.message).toBe(
        'Forbidden to delete a file of this category',
      )
    })
  })

  describe('verdict appeal ruling', () => {
    const request = (role: UserRole, type: InstitutionType) => ({
      user: { currentUser: { role, institution: { type } } },
      case: { verdictAppealCase: { id: uuid(), appealCaseNumber: '1/2025' } },
      caseFile: { category: CaseFileCategory.VERDICT_APPEAL_RULING },
    })

    describe.each(courtOfAppealsRoles)('role %s', (role) => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() =>
          request(role, InstitutionType.COURT_OF_APPEALS),
        )

        then = givenWhenThen()
      })

      it('should activate', () => {
        expect(then.result).toBe(true)
      })
    })

    describe.each([
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
      [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
      [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT],
      [UserRole.DISTRICT_COURT_REGISTRAR, InstitutionType.DISTRICT_COURT],
    ])('role %s at %s', (role, type) => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => request(role, type))

        then = givenWhenThen()
      })

      it('should throw ForbiddenException', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(then.error.message).toBe(
          'Forbidden to delete a file of this category',
        )
      })
    })

    const courtRequest = (appealState: AppealCaseState) => ({
      ...request(
        UserRole.COURT_OF_APPEALS_JUDGE,
        InstitutionType.COURT_OF_APPEALS,
      ),
      case: {
        verdictAppealCase: {
          id: uuid(),
          appealCaseNumber: '1/2025',
          appealState,
        },
      },
    })

    describe.each([
      AppealCaseState.APPEALED,
      AppealCaseState.READY_TO_COMPLETE,
    ])('the verdict appeal is %s', (appealState) => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => courtRequest(appealState))

        then = givenWhenThen()
      })

      it('should activate', () => {
        expect(then.result).toBe(true)
      })
    })

    // Once the outcome has been released, the court's document is part of it
    // and stays.
    describe('the verdict appeal is completed', () => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() =>
          courtRequest(AppealCaseState.COMPLETED),
        )

        then = givenWhenThen()
      })

      it('should throw ForbiddenException', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(then.error.message).toBe(
          'Forbidden when the verdict appeal has been completed',
        )
      })
    })
  })

  describe('ruling order appeal case file', () => {
    const rulingFileId = uuid()

    describe('its own appeal case has no case number', () => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => ({
          case: {
            appealCase: { id: uuid(), appealCaseNumber: '1/2025' },
            rulingOrderAppealCases: [{ id: uuid(), rulingFileId }],
          },
          caseFile: {
            category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
            rulingFileId,
          },
        }))

        then = givenWhenThen()
      })

      it('should activate', () => {
        expect(then.result).toBe(true)
      })
    })

    describe('its own appeal case has a case number', () => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => ({
          case: {
            appealCase: { id: uuid() },
            rulingOrderAppealCases: [
              { id: uuid(), rulingFileId, appealCaseNumber: '1/2025' },
            ],
          },
          caseFile: {
            category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
            rulingFileId,
          },
        }))

        then = givenWhenThen()
      })

      it('should throw ForbiddenException', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
      })
    })
  })

  describe('verdict appeal statement after APPEAL_STATEMENT_SENT', () => {
    const defendantId = uuid()

    describe('party has filed and Landsréttur has no case number', () => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => ({
          case: {
            verdictAppealCase: {
              id: uuid(),
              appealEventLogs: [
                {
                  eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                  defendantId,
                },
              ],
            },
          },
          caseFile: {
            category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            defendantId,
          },
        }))

        then = givenWhenThen()
      })

      it('should throw ForbiddenException', () => {
        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(then.error.message).toBe(
          'Forbidden when the appeal statement has already been filed',
        )
      })
    })

    describe('party has not filed yet', () => {
      let then: Then

      beforeEach(() => {
        mockRequest.mockImplementationOnce(() => ({
          case: {
            verdictAppealCase: { id: uuid(), appealEventLogs: [] },
          },
          caseFile: {
            category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
            defendantId,
          },
        }))

        then = givenWhenThen()
      })

      it('should activate', () => {
        expect(then.result).toBe(true)
      })
    })
  })

  describe.each([
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT,
    CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_STATEMENT_CASE_FILE,
  ])('prosecution verdict appeal statement file %s', (category) => {
    const request = (currentUser: object) => ({
      user: { currentUser },
      case: {
        appealProsecutorId,
        verdictAppealCase: { id: uuid(), appealEventLogs: [] },
      },
      caseFile: { category },
    })

    it('should let the appeal prosecutor delete it', () => {
      mockRequest.mockImplementationOnce(() =>
        request({ id: appealProsecutorId, role: UserRole.PROSECUTOR }),
      )

      expect(givenWhenThen().result).toBe(true)
    })

    it('should let the court of appeals delete it', () => {
      mockRequest.mockImplementationOnce(() =>
        request({
          id: uuid(),
          role: UserRole.COURT_OF_APPEALS_ASSISTANT,
          institution: { type: InstitutionType.COURT_OF_APPEALS },
        }),
      )

      expect(givenWhenThen().result).toBe(true)
    })

    it('should forbid any other prosecutor', () => {
      mockRequest.mockImplementationOnce(() =>
        request({
          id: uuid(),
          role: UserRole.PROSECUTOR,
          institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
        }),
      )

      const then = givenWhenThen()

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(then.error.message).toBe(
        'Only the appeal prosecutor can delete the prosecution verdict appeal statement',
      )
    })
  })

  // The additional files of a verdict appeal stay once added. The appeal
  // prosecutor reaches this route and would otherwise pass every other check
  // before the court of appeals has registered its case number.
  describe.each(verdictAppealAdditionalFileCategories)(
    'verdict appeal additional file %s',
    (category) => {
      it('should throw ForbiddenException for the appeal prosecutor', () => {
        mockRequest.mockImplementationOnce(() => ({
          user: {
            currentUser: {
              id: appealProsecutorId,
              role: UserRole.PROSECUTOR,
              institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
            },
          },
          case: { appealProsecutorId, verdictAppealCase: { id: uuid() } },
          caseFile: { category },
        }))

        expect(givenWhenThen().error).toBeInstanceOf(ForbiddenException)
      })
    },
  )

  // The files the public prosecution office sends in a verdict appeal are its
  // own to remove, and are locked on the verdict appeal's number, not on that
  // of a ruling appeal of the same case.
  describe('prosecution verdict appeal case file', () => {
    const caseFile = {
      category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_CASE_FILE,
    }
    const officeStaff = {
      role: UserRole.PUBLIC_PROSECUTOR_STAFF,
      institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
    }
    const unregistered = {
      appealCase: { id: uuid(), appealCaseNumber: '1/2025' },
      verdictAppealCase: { id: uuid() },
    }

    it('should activate for the office staff before the court of appeals registers the verdict appeal', () => {
      mockRequest.mockImplementationOnce(() => ({
        user: { currentUser: officeStaff },
        case: unregistered,
        caseFile,
      }))

      expect(givenWhenThen().result).toBe(true)
    })

    it.each([
      [UserRole.PROSECUTOR, InstitutionType.POLICE_PROSECUTORS_OFFICE],
      [UserRole.PROSECUTOR, InstitutionType.PUBLIC_PROSECUTORS_OFFICE],
      [UserRole.DISTRICT_COURT_JUDGE, InstitutionType.DISTRICT_COURT],
      [UserRole.COURT_OF_APPEALS_JUDGE, InstitutionType.COURT_OF_APPEALS],
    ])(
      'should throw ForbiddenException for %s at %s before the court of appeals registers the verdict appeal',
      (role, type) => {
        mockRequest.mockImplementationOnce(() => ({
          user: { currentUser: { role, institution: { type } } },
          case: unregistered,
          caseFile,
        }))

        const then = givenWhenThen()

        expect(then.error).toBeInstanceOf(ForbiddenException)
        expect(then.error.message).toBe(
          'Only the public prosecution office can delete the files it sent in a verdict appeal',
        )
      },
    )

    it('should throw ForbiddenException for the office staff once the court of appeals has registered the verdict appeal', () => {
      mockRequest.mockImplementationOnce(() => ({
        user: { currentUser: officeStaff },
        case: {
          appealCase: { id: uuid() },
          verdictAppealCase: { id: uuid(), appealCaseNumber: '555/2026' },
        },
        caseFile,
      }))

      const then = givenWhenThen()

      expect(then.error).toBeInstanceOf(ForbiddenException)
      expect(then.error.message).toBe(
        'Forbidden when the court of appeals has registered its case number',
      )
    })
  })

  // The reviewer at the public prosecutor's office writes the case of another
  // office, but its ruling appeal files are the prosecuting office's.
  describe.each(prosecutionAppealFileCategories)(
    'prosecution appeal file of category %s',
    (category) => {
      const prosecutorsOfficeId = uuid()
      const prosecutorAt = (institutionId: string) => ({
        role: UserRole.PROSECUTOR,
        institution: {
          id: institutionId,
          type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE,
        },
      })

      it('should throw ForbiddenException for a prosecutor at another office', () => {
        mockRequest.mockImplementationOnce(() => ({
          user: { currentUser: prosecutorAt(uuid()) },
          case: { prosecutorsOfficeId, appealCase: { id: uuid() } },
          caseFile: { category },
        }))

        expect(givenWhenThen().error).toBeInstanceOf(ForbiddenException)
      })

      it('should activate for a prosecutor at the prosecuting office', () => {
        mockRequest.mockImplementationOnce(() => ({
          user: { currentUser: prosecutorAt(prosecutorsOfficeId) },
          case: { prosecutorsOfficeId, appealCase: { id: uuid() } },
          caseFile: { category },
        }))

        expect(givenWhenThen().result).toBe(true)
      })
    },
  )

  describe('missing case', () => {
    let then: Then

    beforeEach(() => {
      mockRequest.mockImplementationOnce(() => ({
        caseFile: { category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT },
      }))

      then = givenWhenThen()
    })

    it('should throw InternalServerErrorException', () => {
      expect(then.error).toBeInstanceOf(InternalServerErrorException)
      expect(then.error.message).toBe('Missing case')
    })
  })

  describe('missing case file', () => {
    let then: Then

    beforeEach(() => {
      mockRequest.mockImplementationOnce(() => ({ case: { id: uuid() } }))

      then = givenWhenThen()
    })

    it('should throw InternalServerErrorException', () => {
      expect(then.error).toBeInstanceOf(InternalServerErrorException)
      expect(then.error.message).toBe('Missing case file')
    })
  })
})
