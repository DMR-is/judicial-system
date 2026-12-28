import { ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'

import { RolesGuard } from '@judicial/judicial-system/auth'
import {
  AppealCaseNotificationType,
  User,
  UserRole,
} from '@judicial/judicial-system/types'

import {
  defenderAppealNotificationRule,
  districtCourtAssistantAppealNotificationRule,
  districtCourtJudgeAppealNotificationRule,
  districtCourtRegistrarAppealNotificationRule,
  prosecutorAppealNotificationRule,
  publicProsecutorStaffAppealNotificationRule,
} from '../../guards/rolesRules'
import { NotificationController } from '../../notification.controller'

describe('NotificationController - Send appeal notification rules', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rules: any[]

  beforeEach(() => {
    rules = Reflect.getMetadata(
      'roles-rules',
      NotificationController.prototype.sendAppealNotification,
    )
  })

  it('should give permission to roles', () => {
    expect(rules).toHaveLength(6)
    expect(rules).toContain(prosecutorAppealNotificationRule)
    expect(rules).toContain(defenderAppealNotificationRule)
    expect(rules).toContain(publicProsecutorStaffAppealNotificationRule)
    expect(rules).toContain(districtCourtJudgeAppealNotificationRule)
    expect(rules).toContain(districtCourtRegistrarAppealNotificationRule)
    expect(rules).toContain(districtCourtAssistantAppealNotificationRule)
  })

  // The rules are run through RolesGuard with the route's own metadata, so a
  // role is held to the notification types its rule names.
  describe.each<[UserRole, AppealCaseNotificationType[]]>([
    [
      UserRole.PROSECUTOR,
      [
        AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
        AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
      ],
    ],
    [
      UserRole.DEFENDER,
      [
        AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
        AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
      ],
    ],
    [
      UserRole.PUBLIC_PROSECUTOR_STAFF,
      [AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT],
    ],
    [
      UserRole.DISTRICT_COURT_JUDGE,
      [AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT],
    ],
    [
      UserRole.DISTRICT_COURT_REGISTRAR,
      [AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT],
    ],
    [
      UserRole.DISTRICT_COURT_ASSISTANT,
      [AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT],
    ],
  ])('%s', (role, allowedTypes) => {
    const canSend = (type: AppealCaseNotificationType) =>
      new RolesGuard(new Reflector()).canActivate({
        getHandler: () =>
          NotificationController.prototype.sendAppealNotification,
        switchToHttp: () => ({
          getRequest: () => ({
            user: { currentUser: { role } as User },
            body: { type },
          }),
        }),
      } as unknown as ExecutionContext)

    it.each(allowedTypes)('may send %s', (type) => {
      expect(canSend(type)).toBe(true)
    })

    it.each(
      [
        AppealCaseNotificationType.APPEAL_CASE_FILES_UPDATED,
        AppealCaseNotificationType.VERDICT_APPEAL_FILES_SENT,
        AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT,
        AppealCaseNotificationType.VERDICT_APPEAL_ADDITIONAL_FILES_SENT,
      ].filter((type) => !allowedTypes.includes(type)),
    )('may not send %s', (type) => {
      expect(canSend(type)).toBe(false)
    })
  })
})
