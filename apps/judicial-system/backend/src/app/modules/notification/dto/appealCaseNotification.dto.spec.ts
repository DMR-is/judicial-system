import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'

import { AppealCaseNotificationType } from '@judicial/judicial-system/types'

import { AppealCaseNotificationDto } from './appealCaseNotification.dto'

describe('AppealCaseNotificationDto', () => {
  // A session read from the court's agenda was booked by no user
  it('accepts a court session notification without a user', async () => {
    const errors = await validate(
      plainToInstance(AppealCaseNotificationDto, {
        type: AppealCaseNotificationType.APPEAL_COURT_SESSION_BOOKED,
        appealCourtSessionId: 'session-id',
      }),
    )

    expect(errors).toEqual([])
  })
})
