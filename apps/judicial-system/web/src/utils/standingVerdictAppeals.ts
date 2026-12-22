import {
  AppealSummonsAppellantSide,
  prosecutionRoles,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { AppealEventLog } from '@judicial/judicial-system-web/src/graphql/schema'
import { AppealEventType } from '@judicial/judicial-system-web/src/graphql/schema'

const prosecutionRoleNames: string[] = prosecutionRoles

const isProsecutionEvent = (eventLog: AppealEventLog): boolean =>
  Boolean(eventLog.userRole && prosecutionRoleNames.includes(eventLog.userRole))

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
 * the prosecution appellant side is used. Mirrors standingVerdictAppellants
 * on the backend.
 */
export const getStandingAppealSummonsDefendants = (
  workingCase: Pick<WorkingCase, 'defendants' | 'verdictAppealCase'>,
): StandingAppealSummonsDefendant[] => {
  const verdictAppealCase = workingCase.verdictAppealCase
  const latestByKey = new Map<string, AppealEventLog>()

  for (const eventLog of verdictAppealCase?.appealEventLogs ?? []) {
    if (
      !eventLog.defendantId ||
      !eventLog.created ||
      (eventLog.eventType !== AppealEventType.APPEALED &&
        eventLog.eventType !== AppealEventType.APPEAL_WITHDRAWN)
    ) {
      continue
    }

    const side = isProsecutionEvent(eventLog)
      ? AppealSummonsAppellantSide.PROSECUTION
      : AppealSummonsAppellantSide.DEFENCE
    const key = `${eventLog.defendantId}:${side}`
    const latest = latestByKey.get(key)

    if (!latest || eventLog.created > (latest.created ?? '')) {
      latestByKey.set(key, eventLog)
    }
  }

  const standingByDefendant = new Map<
    string,
    {
      defence?: AppealEventLog
      prosecution?: AppealEventLog
    }
  >()

  for (const [key, eventLog] of latestByKey) {
    if (eventLog.eventType !== AppealEventType.APPEALED) {
      continue
    }

    const [defendantId, side] = key.split(':')
    const entry = standingByDefendant.get(defendantId) ?? {}

    if (side === AppealSummonsAppellantSide.PROSECUTION) {
      entry.prosecution = eventLog
    } else {
      entry.defence = eventLog
    }

    standingByDefendant.set(defendantId, entry)
  }

  return (workingCase.defendants ?? []).flatMap((defendant) => {
    const standing = standingByDefendant.get(defendant.id)

    if (!standing) {
      return []
    }

    const appellantSide = standing.prosecution
      ? AppealSummonsAppellantSide.PROSECUTION
      : AppealSummonsAppellantSide.DEFENCE

    const appealDate =
      appellantSide === AppealSummonsAppellantSide.PROSECUTION
        ? standing.prosecution?.created ?? undefined
        : defendant.verdict?.appealDate ??
          standing.defence?.created ??
          undefined

    return [
      {
        defendantId: defendant.id,
        name: defendant.name,
        nationalId: defendant.nationalId,
        address: defendant.address,
        appellantSide,
        appealDate,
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
