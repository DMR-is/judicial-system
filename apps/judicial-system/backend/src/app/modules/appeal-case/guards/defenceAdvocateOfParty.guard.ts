import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import { isDefenceUser } from '@judicial/judicial-system/types'

import { CivilClaimant, Defendant } from '../../repository'

/**
 * Lets a defence user at a document the court of appeals wrote for a party
 * only when the court of appeals has confirmed them for that party.
 *
 * The case read guard before this one has already established that the user
 * is a confirmed defender or spokesperson somewhere on the case; this guard
 * narrows that to the party named in the route, which the party guard before
 * it has put on the request. A defender of one of the accused is not party to
 * what the court sends the other's defender.
 *
 * The advocate the district court confirmed is not enough: one who did not
 * carry the case on to the court of appeals is not told what that court
 * produced. Any defender confirmed for the appeal is also let at a civil
 * claimant's document, since the defence answers the claims; a spokesperson
 * is never let at a defendant's.
 *
 * Anyone who is not a defence user passes - which of them the route admits is
 * the role rules' business.
 */
@Injectable()
export class DefenceAdvocateOfPartyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest()
    const user = request.user?.currentUser
    const defendant: Defendant | undefined = request.defendant
    const civilClaimant: CivilClaimant | undefined = request.civilClaimant

    // A missing user or party is a misordered guard chain, not a refusal.
    if (!user) {
      throw new InternalServerErrorException('Missing user')
    }

    if (!defendant && !civilClaimant) {
      throw new InternalServerErrorException('Missing party')
    }

    if (!isDefenceUser(user)) {
      return true
    }

    if (defendant) {
      if (
        !Defendant.isConfirmedAppealDefenderOfDefendant(user.nationalId, [
          defendant,
        ])
      ) {
        throw new ForbiddenException(
          `Defender is not confirmed for the appeal of defendant ${defendant.id}`,
        )
      }

      return true
    }

    if (
      civilClaimant &&
      !CivilClaimant.isConfirmedAppealSpokespersonOfCivilClaimant(
        user.nationalId,
        [civilClaimant],
      ) &&
      // Without the case's defendants nobody is let through on this ground.
      !Defendant.isConfirmedAppealDefenderOfDefendant(
        user.nationalId,
        request.case?.defendants,
      )
    ) {
      throw new ForbiddenException(
        `Advocate is not confirmed for the appeal of civil claimant ${civilClaimant.id}`,
      )
    }

    return true
  }
}
