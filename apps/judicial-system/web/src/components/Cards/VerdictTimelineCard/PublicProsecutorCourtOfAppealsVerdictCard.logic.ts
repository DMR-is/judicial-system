import {
  formatDate,
  getServiceRequirementText,
  getVerdictAppealDecision,
} from '@judicial/judicial-system/formatters'
import { isSuccessfulVerdictServiceStatus } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealVerdictReviewDecision,
  ServiceRequirement,
} from '@judicial/judicial-system-web/src/graphql/schema'

import type { VerdictTimelineItem } from './VerdictTimelineBody'
import {
  isAcquittedByPublicProsecutionOffice,
  isAppealedToSupremeCourt,
} from './VerdictTimelineCard.logic'

/**
 * Whether the Court of Appeals' verdict has been served on the defendant.
 */
export const isCourtOfAppealsVerdictServed = (
  defendant: Pick<Defendant, 'appealVerdicts'>,
): boolean => {
  const appealVerdict = defendant.appealVerdicts?.[0]

  return (
    appealVerdict?.serviceRequirement === ServiceRequirement.REQUIRED &&
    Boolean(appealVerdict.serviceDate) &&
    isSuccessfulVerdictServiceStatus(appealVerdict.serviceStatus)
  )
}

/**
 * Whether the public prosecution office may send the Court of Appeals' verdict
 * on this defendant to the prison administration. As on the district court
 * verdict card, the office waits for one of two things: the public prosecution
 * accepting the verdict, or the verdict being served on the defendant while
 * the public prosecution has yet to decide. A verdict the public prosecution
 * wants leave to appeal to the Supreme Court is never sent, served or not, and
 * neither is one that has been appealed there.
 * And as on the district court card, not for a defendant acquitted on the
 * verdict that counts for them, one who has asked for leave to appeal, or one
 * already sent or closed without enforcement.
 */
export const canSendCourtOfAppealsVerdictToPrisonAdmin = (
  workingCase: Pick<WorkingCase, 'verdictAppealCase'>,
  defendant: Pick<
    Defendant,
    | 'id'
    | 'verdict'
    | 'appealVerdicts'
    | 'appealVerdictReviewDecision'
    | 'isSentToPrisonAdmin'
    | 'isClosedWithoutEnforcement'
  >,
): boolean =>
  !isAcquittedByPublicProsecutionOffice(workingCase, defendant) &&
  !defendant.verdict?.defendantHasRequestedAppeal &&
  !isAppealedToSupremeCourt(defendant) &&
  !defendant.isSentToPrisonAdmin &&
  !defendant.isClosedWithoutEnforcement &&
  defendant.appealVerdictReviewDecision !==
    AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL &&
  (defendant.appealVerdictReviewDecision ===
    AppealVerdictReviewDecision.ACCEPT ||
    isCourtOfAppealsVerdictServed(defendant))

/**
 * The bullets of the public prosecution office card for the Court of Appeals'
 * verdict on one defendant: when the prosecution's time to appeal it to the
 * Supreme Court runs out, how the verdict is served on the defendant, then
 * what the office has done about enforcing it.
 */
export const getPublicProsecutorCourtOfAppealsVerdictItems = (
  defendant: Pick<
    Defendant,
    | 'isSentToPrisonAdmin'
    | 'sentToPrisonAdminDate'
    | 'isClosedWithoutEnforcement'
    | 'closedWithoutEnforcementDate'
    | 'appealVerdicts'
  >,
  prosecutionAppealDeadline: Date | undefined,
  // The service decision is for the public prosecution office and its
  // prosecutors, as on the district court verdict card.
  canSeeServiceDecision = true,
): VerdictTimelineItem[] => {
  const items: VerdictTimelineItem[] = []

  if (prosecutionAppealDeadline) {
    items.push({
      text: `Áfrýjunarfrestur ákæruvalds: ${formatDate(
        prosecutionAppealDeadline,
      )}`,
    })
  }

  const appealVerdict = defendant.appealVerdicts?.[0]
  // Radio choices are saved as drafts and only count once staff confirm them.
  const isServiceDecisionConfirmed = Boolean(
    appealVerdict?.serviceDecisionConfirmedDate,
  )
  const serviceRequirementText =
    canSeeServiceDecision &&
    isServiceDecisionConfirmed &&
    appealVerdict?.serviceRequirement
      ? getServiceRequirementText(appealVerdict.serviceRequirement)
      : undefined

  if (serviceRequirementText) {
    items.push({ text: serviceRequirementText })
  }

  if (isCourtOfAppealsVerdictServed(defendant) && appealVerdict?.serviceDate) {
    items.push({
      text: `Dómur birtur ${formatDate(appealVerdict.serviceDate)}`,
    })
  }

  // The stance is either a staff draft from the same form, shown once
  // confirmed, or reported by the police at service, once the police hold the
  // document and staff can no longer change the row.
  if (
    appealVerdict?.appealDecision &&
    (isServiceDecisionConfirmed || appealVerdict.externalPoliceDocumentId)
  ) {
    items.push({
      text: `Afstaða dómfellda: ${getVerdictAppealDecision(
        appealVerdict.appealDecision,
      )}`,
    })
  }

  if (appealVerdict?.appealDate) {
    items.push({
      text: `Áfrýjað til Hæstaréttar ${formatDate(appealVerdict.appealDate)}`,
    })
  }

  if (defendant.isSentToPrisonAdmin && defendant.sentToPrisonAdminDate) {
    items.push({
      text: `Sent til fullnustu ${formatDate(defendant.sentToPrisonAdminDate)}`,
    })
  }

  if (
    defendant.isClosedWithoutEnforcement &&
    defendant.closedWithoutEnforcementDate
  ) {
    items.push({
      text: `Máli lokið án fullnustu ${formatDate(
        defendant.closedWithoutEnforcementDate,
      )}`,
    })
  }

  return items
}
