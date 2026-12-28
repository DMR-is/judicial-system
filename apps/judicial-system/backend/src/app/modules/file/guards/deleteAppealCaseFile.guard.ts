import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import {
  AppealCaseState,
  canSendDistrictCourtVerdictAppealCaseFiles,
  CaseFileCategory,
  getAppealFileDeletionLockReason,
  isProsecutionVerdictAppealCaseFileCategory,
  isPublicProsecutionOfficeUser,
  isVerdictAppealAdditionalFileCategory,
} from '@judicial/judicial-system/types'

import { findAppealCaseOfCaseFile } from '../../appeal-case'
import { Case, CaseFile } from '../../repository'
import {
  canChangeProsecutionVerdictAppealStatementFile,
  canUserModifyCaseFileCategory,
} from './caseFileCategory'
import { isProsecutionAppealFileOfAnotherOffice } from './prosecutionAppealFile'

// Appeal files submitted by the parties are delivered to the court of appeals
// as soon as it registers its case number, so from that point on they can no
// longer be deleted. So are the files the public prosecution office sends in a
// verdict appeal, locked on the verdict appeal's number. A verdict-appeal
// greinargerð also locks once that party has recorded APPEAL_STATEMENT_SENT.
// The court of appeals' own documents are not affected, and its judgment or
// ruling on a verdict appeal is its own to delete until the appeal is
// completed.
@Injectable()
export class DeleteAppealCaseFileGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const theCase: Case = request.case

    if (!theCase) {
      throw new InternalServerErrorException('Missing case')
    }

    const caseFile: CaseFile = request.caseFile

    if (!caseFile) {
      throw new InternalServerErrorException('Missing case file')
    }

    if (
      !canUserModifyCaseFileCategory(
        request.user?.currentUser,
        caseFile.category,
      )
    ) {
      throw new ForbiddenException(
        'Forbidden to delete a file of this category',
      )
    }

    if (
      isProsecutionAppealFileOfAnotherOffice(
        request.user?.currentUser,
        theCase,
        caseFile.category,
      )
    ) {
      throw new ForbiddenException(
        'Only the prosecuting office can delete the prosecution appeal files',
      )
    }

    if (
      !canChangeProsecutionVerdictAppealStatementFile(
        theCase,
        request.user?.currentUser,
        caseFile.category,
      )
    ) {
      throw new ForbiddenException(
        'Only the appeal prosecutor can delete the prosecution verdict appeal statement',
      )
    }

    // The files the public prosecution office sends in a verdict appeal are
    // its own: the parties have been told about them, so nobody else on the
    // case removes them.
    if (
      isProsecutionVerdictAppealCaseFileCategory(caseFile.category) &&
      !isPublicProsecutionOfficeUser(request.user?.currentUser)
    ) {
      throw new ForbiddenException(
        'Only the public prosecution office can delete the files it sent in a verdict appeal',
      )
    }

    // The additional files the parties add to a verdict appeal are part of
    // the record once sent, as they are before the district court: the
    // court and the other parties may already have read them. A file sent
    // in error is for the court to reject, leaving it visible as rejected,
    // not for anyone to delete. This route lets the prosecution and the
    // courts delete any category not refused here, so these are refused
    // outright.
    if (isVerdictAppealAdditionalFileCategory(caseFile.category)) {
      throw new ForbiddenException(
        'Forbidden to delete an additional file of a verdict appeal',
      )
    }

    // Once the outcome of a verdict appeal has been released, the court's
    // judgment or ruling is part of it and stays.
    if (
      caseFile.category === CaseFileCategory.VERDICT_APPEAL_RULING &&
      theCase.verdictAppealCase?.appealState === AppealCaseState.COMPLETED
    ) {
      throw new ForbiddenException(
        'Forbidden when the verdict appeal has been completed',
      )
    }

    // The files the district court sends in a verdict appeal follow the
    // appeal: once it is completed or withdrawn the public prosecution office
    // keeps what it was sent.
    if (
      caseFile.category ===
        CaseFileCategory.DISTRICT_COURT_VERDICT_APPEAL_CASE_FILE &&
      !canSendDistrictCourtVerdictAppealCaseFiles(
        request.user?.currentUser,
        theCase.verdictAppealCase,
      )
    ) {
      throw new ForbiddenException(
        'Forbidden when the verdict appeal is completed or withdrawn',
      )
    }

    const appealCase = findAppealCaseOfCaseFile(theCase, caseFile)
    const party = {
      defendantId: caseFile.defendantId,
      civilClaimantId: caseFile.civilClaimantId,
    }

    const lockReason = getAppealFileDeletionLockReason(
      caseFile.category,
      appealCase,
      party,
    )

    if (lockReason === 'statement_filed') {
      throw new ForbiddenException(
        'Forbidden when the appeal statement has already been filed',
      )
    }

    if (lockReason) {
      throw new ForbiddenException(
        'Forbidden when the court of appeals has registered its case number',
      )
    }

    return true
  }
}
