import { ExecutionContext, ForbiddenException } from '@nestjs/common'

import {
  AppealCaseState,
  AppealEventType,
  DefendantEventType,
  UserRole,
} from '@judicial/judicial-system/types'

import { DistrictVerdictServiceCertificateGuard } from '../../guards/districtVerdictServiceCertificate.guard'

describe('DistrictVerdictServiceCertificateGuard', () => {
  const guard = new DistrictVerdictServiceCertificateGuard()

  // Co-defendants sent on different verdicts: the appellant after the Court
  // of Appeals ruled, on its verdict, and the co-defendant, who is not party
  // to the appeal, on the district court verdict.
  const theCase = {
    id: 'case',
    verdictAppealCase: {
      appealState: AppealCaseState.COMPLETED,
      appealRulingDate: new Date('2026-10-02T12:00:00.000Z'),
      appealEventLogs: [
        {
          defendantId: 'appellant',
          eventType: AppealEventType.APPEALED,
          created: new Date('2026-05-10T12:00:00.000Z'),
        },
      ],
    },
    defendants: [
      {
        id: 'appellant',
        isSentToPrisonAdmin: true,
        eventLogs: [
          {
            eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
            created: new Date('2026-11-30T12:00:00.000Z'),
          },
        ],
      },
      {
        id: 'co-defendant',
        isSentToPrisonAdmin: true,
        eventLogs: [
          {
            eventType: DefendantEventType.SENT_TO_PRISON_ADMIN,
            created: new Date('2026-06-10T12:00:00.000Z'),
          },
        ],
      },
    ],
  }

  const canActivate = (role: UserRole, defendantId: string) =>
    guard.canActivate({
      switchToHttp: () => ({
        getRequest: () => ({
          user: { currentUser: { role } },
          case: theCase,
          defendant: theCase.defendants.find(({ id }) => id === defendantId),
        }),
      }),
    } as ExecutionContext)

  it("refuses the prison system a defendant enforced on the Court of Appeals' verdict", () => {
    expect(() =>
      canActivate(UserRole.PRISON_SYSTEM_STAFF, 'appellant'),
    ).toThrow(ForbiddenException)
  })

  it('lets the prison system through for a co-defendant enforced on the district court verdict', () => {
    expect(canActivate(UserRole.PRISON_SYSTEM_STAFF, 'co-defendant')).toBe(true)
  })

  it('lets the public prosecution office through for either defendant', () => {
    expect(canActivate(UserRole.PUBLIC_PROSECUTOR_STAFF, 'appellant')).toBe(
      true,
    )
  })
})
