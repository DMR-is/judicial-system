import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import { Case } from '../../repository'
import { isProsecutionAppealFileOfAnotherOffice } from './prosecutionAppealFile'

// Keeps a prosecutor who is no party to a ruling appeal from filing the
// prosecution's files on it. Every other file is left to the guards before
// this one.
@Injectable()
export class CreateAppealCaseFileGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const theCase: Case = request.case

    if (!theCase) {
      throw new InternalServerErrorException('Missing case')
    }

    if (
      isProsecutionAppealFileOfAnotherOffice(
        request.user?.currentUser,
        theCase,
        request.body?.category,
      )
    ) {
      throw new ForbiddenException(
        'Only the prosecuting office can file the prosecution appeal files',
      )
    }

    return true
  }
}
