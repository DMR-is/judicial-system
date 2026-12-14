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
    expect(rules).toHaveLength(5)
    expect(rules).toContain(prosecutorAppealNotificationRule)
    expect(rules).toContain(defenderAppealNotificationRule)
    expect(rules).toContain(districtCourtJudgeAppealNotificationRule)
    expect(rules).toContain(districtCourtRegistrarAppealNotificationRule)
    expect(rules).toContain(districtCourtAssistantAppealNotificationRule)
  })

  // The rules are run through RolesGuard with the route's own metadata, so a
  // district court role is held to the one notification type its rule names.
  describe.each([
    UserRole.DISTRICT_COURT_JUDGE,
    UserRole.DISTRICT_COURT_REGISTRAR,
    UserRole.DISTRICT_COURT_ASSISTANT,
  ])('%s', (role) => {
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

    it('may send DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT and nothing else', () => {
      expect(Object.values(AppealCaseNotificationType).filter(canSend)).toEqual(
        [AppealCaseNotificationType.DISTRICT_COURT_VERDICT_APPEAL_FILES_SENT],
      )
    })
  })
})
