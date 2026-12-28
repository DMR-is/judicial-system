import { RolesRule, RulesType } from '@judicial/judicial-system/auth'
import {
  AppealCaseNotificationType,
  RequestCaseNotificationType,
  UserRole,
} from '@judicial/judicial-system/types'

// Allows prosecutors to send notifications
export const prosecutorNotificationRule: RolesRule = {
  role: UserRole.PROSECUTOR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    RequestCaseNotificationType.HEADS_UP,
    RequestCaseNotificationType.READY_FOR_COURT,
    RequestCaseNotificationType.CASE_FILES_UPDATED,
  ],
}

// Allows defenders to send notifications
export const defenderNotificationRule: RolesRule = {
  role: UserRole.DEFENDER,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [RequestCaseNotificationType.CASE_FILES_UPDATED],
}

// Allows prosecutors to send appeal case notifications. Which prosecutor
// may announce additional files of a verdict appeal is the service's to say.
export const prosecutorAppealNotificationRule: RolesRule = {
  role: UserRole.PROSECUTOR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
    AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
  ],
}

// Allows defenders to send appeal case notifications. Which advocate may
// announce additional files of a verdict appeal is the service's to say.
export const defenderAppealNotificationRule: RolesRule = {
  role: UserRole.DEFENDER,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
    AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
  ],
}

// Allows public prosecution office staff to tell the court of appeals and the
// defence that they have sent new files in a verdict appeal
export const publicProsecutorStaffAppealNotificationRule: RolesRule = {
  role: UserRole.PUBLIC_PROSECUTOR_STAFF,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT],
}

// Allows district court judges to send notifications
export const districtCourtJudgeNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_JUDGE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [RequestCaseNotificationType.ADVOCATE_ASSIGNED],
}

// Allows district court registrars to send notifications
export const districtCourtRegistrarNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_REGISTRAR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [RequestCaseNotificationType.ADVOCATE_ASSIGNED],
}

// Allows district court assistants to send notifications
export const districtCourtAssistantNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_ASSISTANT,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [RequestCaseNotificationType.ADVOCATE_ASSIGNED],
}

// Allows the district court to tell the public prosecution office that it has
// sent files in a verdict appeal
export const districtCourtJudgeAppealNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_JUDGE,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
  ],
}

export const districtCourtRegistrarAppealNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_REGISTRAR,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
  ],
}

export const districtCourtAssistantAppealNotificationRule: RolesRule = {
  role: UserRole.DISTRICT_COURT_ASSISTANT,
  type: RulesType.FIELD_VALUES,
  dtoField: 'type',
  dtoFieldValues: [
    AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
  ],
}
