import { v4 as uuid } from 'uuid'

import {
  ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common'

import {
  CaseFileCategory,
  InstitutionType,
  prosecutionAppealFileCategories,
  UserRole,
} from '@judicial/judicial-system/types'

import { CreateAppealCaseFileGuard } from '../createAppealCaseFile.guard'

interface Then {
  result: boolean
  error: Error
}

describe('Create Appeal Case File Guard', () => {
  const prosecutionRoles = [
    UserRole.PROSECUTOR,
    UserRole.PROSECUTOR_REPRESENTATIVE,
  ]
  const prosecutorsOfficeId = uuid()
  const theCase = { id: uuid(), prosecutorsOfficeId }

  const userAt = (role: UserRole, institutionId: string) => ({
    id: uuid(),
    role,
    institution: {
      id: institutionId,
      type: InstitutionType.POLICE_PROSECUTORS_OFFICE,
    },
  })

  const givenWhenThen = (request: unknown): Then => {
    const then = {} as Then

    try {
      then.result = new CreateAppealCaseFileGuard().canActivate({
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext)
    } catch (error) {
      then.error = error as Error
    }

    return then
  }

  describe.each(prosecutionAppealFileCategories)(
    'prosecution appeal file of category %s',
    (category) => {
      it.each(prosecutionRoles)(
        'should activate for a %s at the prosecuting office',
        (role) => {
          const then = givenWhenThen({
            case: theCase,
            user: { currentUser: userAt(role, prosecutorsOfficeId) },
            body: { category },
          })

          expect(then.result).toBe(true)
        },
      )

      // The reviewer at the public prosecutor's office writes the case, but
      // is no party to its ruling appeals.
      it.each(prosecutionRoles)(
        'should throw ForbiddenException for a %s at another office',
        (role) => {
          const then = givenWhenThen({
            case: theCase,
            user: { currentUser: userAt(role, uuid()) },
            body: { category },
          })

          expect(then.error).toBeInstanceOf(ForbiddenException)
        },
      )
    },
  )

  // Only the prosecution's ruling appeal files are this guard's business.
  it.each([
    CaseFileCategory.PROSECUTOR_CASE_FILE,
    CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
    undefined,
  ])(
    'should activate for a prosecutor at another office filing %s',
    (category) => {
      const then = givenWhenThen({
        case: theCase,
        user: { currentUser: userAt(UserRole.PROSECUTOR, uuid()) },
        body: { category },
      })

      expect(then.result).toBe(true)
    },
  )

  it('should activate for a court of appeals user', () => {
    const then = givenWhenThen({
      case: theCase,
      user: {
        currentUser: userAt(UserRole.COURT_OF_APPEALS_JUDGE, uuid()),
      },
      body: { category: CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT },
    })

    expect(then.result).toBe(true)
  })

  it('should throw InternalServerErrorException when the case is missing', () => {
    const then = givenWhenThen({ body: {} })

    expect(then.error).toBeInstanceOf(InternalServerErrorException)
  })
})
