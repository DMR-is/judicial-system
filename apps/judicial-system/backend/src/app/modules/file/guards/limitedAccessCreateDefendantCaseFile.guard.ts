import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import {
  CaseFileCategory,
  getRequestCaseDefenderDefendants,
  isCompletedCase,
  isRequestCase,
  User,
} from '@judicial/judicial-system/types'

import { Case, Defendant } from '../../repository'

// The defence appeal files of a request case, each filed for a defendant by
// that defendant's defender.
const requestCaseCaseFileCategories = [
  CaseFileCategory.DEFENDANT_APPEAL_BRIEF,
  CaseFileCategory.DEFENDANT_APPEAL_BRIEF_CASE_FILE,
  CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
  CaseFileCategory.DEFENDANT_APPEAL_STATEMENT_CASE_FILE,
  CaseFileCategory.DEFENDANT_APPEAL_CASE_FILE,
]

const districtConfirmedCaseFileCategories = [
  CaseFileCategory.DEFENDANT_APPEAL_BRIEF,
  CaseFileCategory.DEFENDANT_APPEAL_BRIEF_CASE_FILE,
  CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
  CaseFileCategory.DEFENDANT_APPEAL_STATEMENT_CASE_FILE,
  CaseFileCategory.DEFENDANT_APPEAL_CASE_FILE,
  CaseFileCategory.DEFENDANT_APPEAL_DECLARATION,
  CaseFileCategory.DEFENDANT_APPEAL_DECLARATION_CASE_FILE,
]

// Verdict-appeal greinargerð (and its attachments) requires Landsréttur's
// confirmation of the appeal advocate — distinct from the district defender.
// So do the additional files of the appeal: an advocate who was replaced or
// waived is no longer the confirmed one and adds nothing more.
const appealConfirmedCaseFileCategories = [
  CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
  CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT_CASE_FILE,
  CaseFileCategory.DEFENDANT_VERDICT_APPEAL_ADDITIONAL_FILE,
]

@Injectable()
export class LimitedAccessCreateDefendantCaseFileGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const user: User = request.user?.currentUser

    if (!user) {
      throw new InternalServerErrorException('Missing user')
    }

    const defendant: Defendant = request.defendant

    if (!defendant) {
      throw new InternalServerErrorException('Missing defendant')
    }

    const caseFileCategory: CaseFileCategory | undefined =
      request.body?.category

    if (!caseFileCategory) {
      throw new BadRequestException('Missing case file category')
    }

    const theCase: Case = request.case

    if (!theCase) {
      throw new InternalServerErrorException('Missing case')
    }

    if (isRequestCase(theCase.type)) {
      // Request cases have no defender confirmation: the defendant's registered
      // defender files for them, once the case is completed - an appeal brief
      // is uploaded before the appeal itself is filed.
      return (
        isCompletedCase(theCase.state) &&
        getRequestCaseDefenderDefendants(user.nationalId, [defendant]).length >
          0 &&
        requestCaseCaseFileCategories.includes(caseFileCategory)
      )
    }

    const isDistrictConfirmed = Defendant.isConfirmedDefenderOfDefendant(
      user.nationalId,
      [defendant],
    )
    const isAppealConfirmed = Defendant.isConfirmedAppealDefenderOfDefendant(
      user.nationalId,
      [defendant],
    )

    if (
      appealConfirmedCaseFileCategories.includes(caseFileCategory) &&
      isAppealConfirmed
    ) {
      return true
    }

    if (
      districtConfirmedCaseFileCategories.includes(caseFileCategory) &&
      isDistrictConfirmed
    ) {
      return true
    }

    return false
  }
}
