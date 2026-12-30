import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import { type User, UserRole } from '@judicial/judicial-system/types'

import { getDefendantsSentOnVerdict } from '../../../formatters'
import { Case, Defendant } from '../../repository'

/**
 * Refuses the prison system the service certificate of the district court
 * verdict for a defendant it enforces the Court of Appeals' verdict on. That
 * defendant was sent to it on the later verdict, and the certificate of the
 * verdict it replaced is no part of what was sent. A co-defendant enforced on
 * the district court verdict is unaffected, as is every other user.
 *
 * Runs after the case and defendant guards, which put both on the request.
 */
@Injectable()
export class DistrictVerdictServiceCertificateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()

    const user: User | undefined = request.user?.currentUser

    if (!user) {
      throw new InternalServerErrorException('Missing user')
    }

    const theCase: Case = request.case

    if (!theCase) {
      throw new InternalServerErrorException('Missing case')
    }

    const defendant: Defendant = request.defendant

    if (!defendant) {
      throw new InternalServerErrorException('Missing defendant')
    }

    if (user.role !== UserRole.PRISON_SYSTEM_STAFF) {
      return true
    }

    const isEnforcedOnCourtOfAppealsVerdict = getDefendantsSentOnVerdict(
      theCase,
      'COURT_OF_APPEALS',
    ).some((sentDefendant) => sentDefendant.id === defendant.id)

    if (isEnforcedOnCourtOfAppealsVerdict) {
      throw new ForbiddenException(
        `Defendant ${defendant.id} of case ${theCase.id} is enforced on the court of appeals verdict`,
      )
    }

    return true
  }
}
