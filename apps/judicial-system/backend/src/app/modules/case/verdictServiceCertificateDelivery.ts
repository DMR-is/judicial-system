import {
  DefendantEventType,
  getIndictmentAppealDeadline,
  ServiceRequirement,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import { AppealVerdict, DefendantEventLog, Verdict } from '../repository'

type ServedVerdict = Pick<
  Verdict | AppealVerdict,
  'serviceDate' | 'serviceRequirement' | 'serviceStatus'
>

// A verdict's service certificate goes to LÖKE once the verdict was served on
// the defendant and the appeal deadline counted from the service date has
// passed. The same holds for a district court verdict and a court of appeals
// verdict.
export const isServiceCertificateDue = (verdict: ServedVerdict): boolean => {
  if (
    !verdict.serviceDate ||
    verdict.serviceRequirement !== ServiceRequirement.REQUIRED ||
    verdict.serviceStatus === VerdictServiceStatus.NOT_APPLICABLE
  ) {
    return false
  }

  return getIndictmentAppealDeadline({
    baseDate: verdict.serviceDate,
    isFine: false,
  }).isDeadlineExpired
}

export const wasVerdictServiceCertificateDeliveredToPolice = (
  eventLogs: DefendantEventLog[] | undefined,
  verdict: Pick<Verdict, 'id' | 'created'>,
): boolean => {
  return (
    eventLogs?.some((eventLog) => {
      if (
        eventLog.eventType !==
        DefendantEventType.VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE
      ) {
        return false
      }

      if (eventLog.verdictId === verdict.id) {
        return true
      }

      // Pre-backfill / leftover null: treat as delivered for this verdict
      // only if the verdict already existed when the event was written
      // (so a later replacement verdict still delivers).
      return (
        (eventLog.verdictId === undefined || eventLog.verdictId === null) &&
        verdict.created <= eventLog.created
      )
    }) ?? false
  )
}

// The event names no verdict: a defendant has one court of appeals verdict,
// corrected in place, so a certificate is sent for it at most once.
export const wasAppealVerdictServiceCertificateDeliveredToPolice = (
  eventLogs: DefendantEventLog[] | undefined,
): boolean =>
  eventLogs?.some(
    (eventLog) =>
      eventLog.eventType ===
      DefendantEventType.APPEAL_VERDICT_SERVICE_CERTIFICATE_DELIVERED_TO_POLICE,
  ) ?? false
