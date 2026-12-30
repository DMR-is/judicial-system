import { Observable } from 'rxjs'
import { map } from 'rxjs/operators'

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common'

import {
  AppealCaseType,
  isDefenceUser,
  User,
} from '@judicial/judicial-system/types'

import { AppealCase } from '../../repository'
import { getVerdictAppealOutcomeOverride } from '../appealCase.helpers'

const presentAppealCase = (appealCase: AppealCase | undefined, user?: User) => {
  if (appealCase?.appealType !== AppealCaseType.VERDICT) {
    return appealCase
  }

  const outcomeOverride = getVerdictAppealOutcomeOverride(appealCase, user)

  // What a verdict appeal carries is decided per party where the case is
  // read. A defence user acting on the appeal is only told which appeal it
  // is and where it stands, and reads the rest off the case.
  if (isDefenceUser(user)) {
    const { appealState } = {
      appealState: appealCase.appealState,
      ...outcomeOverride,
    }

    return {
      id: appealCase.id,
      created: appealCase.created,
      modified: appealCase.modified,
      caseId: appealCase.caseId,
      appealType: appealCase.appealType,
      appealState,
    }
  }

  return { ...appealCase.toJSON<Record<string, unknown>>(), ...outcomeOverride }
}

// The appeal case routes return the stored appeal case row, or a list of them,
// which never passes through the case interceptor, so the court of appeals'
// conclusion of a verdict appeal is withheld from every other user here as
// well, and so is the rest of the appeal from the defence.
@Injectable()
export class VerdictAppealOutcomeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest()
    const user: User | undefined = request.user?.currentUser

    return next
      .handle()
      .pipe(
        map((result?: AppealCase | AppealCase[]) =>
          Array.isArray(result)
            ? result.map((appealCase) => presentAppealCase(appealCase, user))
            : presentAppealCase(result, user),
        ),
      )
  }
}
