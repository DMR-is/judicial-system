import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import {
  CaseFileCategory,
  isDefenceUser,
  isIndictmentCase,
  User,
} from '@judicial/judicial-system/types'

import { Case } from '../../repository'

@Injectable()
export class LimitedAccessCreateCaseFileGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const user: User = request.user?.currentUser

    if (!user) {
      throw new InternalServerErrorException('Missing user')
    }

    const theCase: Case = request.case

    if (!theCase) {
      throw new InternalServerErrorException('Missing case')
    }

    const caseFileCategory: CaseFileCategory | undefined =
      request.body?.category

    if (!caseFileCategory) {
      throw new BadRequestException('Missing case file category')
    }

    if (!isDefenceUser(user)) {
      // Only defence users can create limited access case files
      return false
    }

    if (!isIndictmentCase(theCase.type)) {
      // The defence appeal files of a request case are filed per defendant,
      // through the defendant's file route
      return false
    }

    // Defendant or civil claimant can create these case files
    return [
      CaseFileCategory.DEFENDANT_CASE_FILE,
      CaseFileCategory.CIVIL_CLAIMANT_SPOKESPERSON_CASE_FILE,
      CaseFileCategory.CIVIL_CLAIMANT_LEGAL_SPOKESPERSON_CASE_FILE,
    ].includes(caseFileCategory)
  }
}
