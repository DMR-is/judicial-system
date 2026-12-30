import {
  AppealSummonsAppellantSide,
  getStandingVerdictAppealEvents,
  getVerdictAppellantSide,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'

export type StandingAppealSummonsDefendant = {
  defendantId: string
  name?: string | null
  nationalId?: string | null
  address?: string | null
  appellantSide: AppealSummonsAppellantSide
  appealDate?: string
}

/**
 * Defendants with a standing verdict appeal, one row each. When both the
 * defence and the prosecution have a standing appeal for the same defendant,
 * the prosecution appellant side is used.
 */
export const getStandingAppealSummonsDefendants = (
  workingCase: Pick<WorkingCase, 'defendants' | 'verdictAppealCase'>,
): StandingAppealSummonsDefendant[] => {
  const standingEvents = getStandingVerdictAppealEvents(
    workingCase.verdictAppealCase?.appealEventLogs,
  )

  return (workingCase.defendants ?? []).flatMap((defendant) => {
    const standing = standingEvents.filter(
      (eventLog) => eventLog.defendantId === defendant.id,
    )

    if (standing.length === 0) {
      return []
    }

    const prosecution = standing.find(
      (eventLog) =>
        getVerdictAppellantSide(eventLog.userRole) === 'PROSECUTION',
    )

    return [
      {
        defendantId: defendant.id,
        name: defendant.name,
        nationalId: defendant.nationalId,
        address: defendant.address,
        appellantSide: prosecution
          ? AppealSummonsAppellantSide.PROSECUTION
          : AppealSummonsAppellantSide.DEFENCE,
        appealDate:
          (prosecution
            ? prosecution.created
            : defendant.verdict?.appealDate ?? standing[0].created) ??
          undefined,
      },
    ]
  })
}

export const getEarliestStandingAppealDate = (
  defendants: Pick<StandingAppealSummonsDefendant, 'appealDate'>[],
): string | undefined => {
  const dates = defendants
    .map((defendant) => defendant.appealDate)
    .filter((date): date is string => Boolean(date))
    .sort()

  return dates[0]
}
