import {
  isSuccessfulVerdictServiceStatus,
  type VerdictServiceStatus,
} from './defendant'
import type { InstitutionUser } from './user'
import {
  isCourtOfAppealsUser,
  isDistrictCourtUser,
  isPublicProsecutionOfficeUser,
  isPublicProsecutionUser,
} from './user'

export enum AppealSummonsAppellantSide {
  DEFENCE = 'DEFENCE',
  PROSECUTION = 'PROSECUTION',
}

export enum AppealSummonsAction {
  ISSUE = 'ISSUE',
  EDIT = 'EDIT',
  DELETE = 'DELETE',
  OPEN = 'OPEN',
  CONFIRM = 'CONFIRM',
  SEND_TO_SERVICE = 'SEND_TO_SERVICE',
  SEND_TO_COURT_OF_APPEALS = 'SEND_TO_COURT_OF_APPEALS',
}

export type AppealSummonsStatus = 'draft' | 'confirmed' | 'inService' | 'sent'

export interface AppealSummonsStatusFields {
  confirmedDate?: Date | string | null
  sentToCourtOfAppealsDate?: Date | string | null
  services?: unknown[] | null
}

export const getAppealSummonsStatus = (
  summons: AppealSummonsStatusFields,
): AppealSummonsStatus => {
  if (summons.sentToCourtOfAppealsDate) {
    return 'sent'
  }

  if (
    summons.services !== undefined &&
    summons.services !== null &&
    summons.services.length > 0
  ) {
    return 'inService'
  }

  if (summons.confirmedDate) {
    return 'confirmed'
  }

  return 'draft'
}

export const canIssueAppealSummons = (
  user: InstitutionUser | undefined,
  hasVerdictAppealCase: boolean,
): boolean => isPublicProsecutionOfficeUser(user) && hasVerdictAppealCase

export const canConfirmAppealSummons = (
  user: InstitutionUser | undefined,
): boolean => isPublicProsecutionUser(user)

export const canPerformAppealSummonsAction = (
  action: AppealSummonsAction,
  summons: AppealSummonsStatusFields,
  user: InstitutionUser | undefined,
): boolean => {
  if (action === AppealSummonsAction.CONFIRM) {
    return (
      canConfirmAppealSummons(user) &&
      getAppealSummonsStatus(summons) === 'draft'
    )
  }

  if (action === AppealSummonsAction.OPEN) {
    if (isPublicProsecutionOfficeUser(user) || isPublicProsecutionUser(user)) {
      return true
    }

    // The court of appeals and the district court, which is asked for the
    // appeal's files when a summons is sent, open a summons once it is sent.
    return (
      (isCourtOfAppealsUser(user) || isDistrictCourtUser(user)) &&
      getAppealSummonsStatus(summons) === 'sent'
    )
  }

  if (!isPublicProsecutionOfficeUser(user)) {
    return false
  }

  if (action === AppealSummonsAction.SEND_TO_SERVICE) {
    const status = getAppealSummonsStatus(summons)

    // Service and sending to Landsréttur are independent once confirmed.
    return status === 'confirmed' || status === 'inService' || status === 'sent'
  }

  if (action === AppealSummonsAction.SEND_TO_COURT_OF_APPEALS) {
    const status = getAppealSummonsStatus(summons)

    return status === 'confirmed' || status === 'inService'
  }

  if (
    action === AppealSummonsAction.EDIT ||
    action === AppealSummonsAction.DELETE
  ) {
    const status = getAppealSummonsStatus(summons)

    return status === 'draft' || status === 'confirmed'
  }

  return false
}

export interface AppealSummonsServiceFields {
  serviceStatus?: VerdictServiceStatus | null
  serviceDate?: Date | string | null
}

// A service certificate exists for each recipient the summons was served on.
export const hasAppealSummonsServiceCertificate = (
  service: AppealSummonsServiceFields,
): boolean =>
  isSuccessfulVerdictServiceStatus(service.serviceStatus) &&
  Boolean(service.serviceDate)

// The court of appeals robot files a service certificate under the court's
// case number, next to the summons it belongs to. It is therefore due once the
// certificate exists, the summons has been sent to the court and the court has
// registered its number.
export const isAppealSummonsServiceCertificateDue = (
  appealCase: { appealCaseNumber?: string | null },
  summons: AppealSummonsStatusFields,
  service: AppealSummonsServiceFields,
): boolean =>
  hasAppealSummonsServiceCertificate(service) &&
  Boolean(summons.sentToCourtOfAppealsDate) &&
  Boolean(appealCase.appealCaseNumber)

// The public prosecutor's office opens every service certificate, the court of
// appeals those of a summons that has been sent to it, and no one else any.
export const canSeeAppealSummonsServiceCertificate = (
  summons: AppealSummonsStatusFields,
  service: AppealSummonsServiceFields,
  user: InstitutionUser | undefined,
): boolean => {
  if (!hasAppealSummonsServiceCertificate(service)) {
    return false
  }

  if (isPublicProsecutionOfficeUser(user) || isPublicProsecutionUser(user)) {
    return true
  }

  return isCourtOfAppealsUser(user) && Boolean(summons.sentToCourtOfAppealsDate)
}
