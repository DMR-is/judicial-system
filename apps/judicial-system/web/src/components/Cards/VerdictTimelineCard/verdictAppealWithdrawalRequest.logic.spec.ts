import type { AppealEventLog } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealEventType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import { getVerdictAppealWithdrawalRequestItem } from './verdictAppealWithdrawalRequest.logic'

const event = (
  defendantId: string,
  eventType: AppealEventType,
  created: string,
  userRole = UserRole.DEFENDER,
): AppealEventLog => ({
  id: created,
  defendantId,
  eventType,
  userRole,
  created,
})

describe('getVerdictAppealWithdrawalRequestItem', () => {
  const appealed = event('d1', AppealEventType.APPEALED, '2026-06-04T10:00:00Z')
  const requested = event(
    'd1',
    AppealEventType.APPEAL_WITHDRAWAL_REQUESTED,
    '2026-06-09T10:00:00Z',
  )

  it('tells when the request was sent', () => {
    expect(
      getVerdictAppealWithdrawalRequestItem(
        { appealEventLogs: [appealed, requested] },
        'd1',
      ),
    ).toEqual({ text: 'Beiðni um afturköllun send 09.06.2026' })
  })

  it('says nothing where no request was made', () => {
    expect(
      getVerdictAppealWithdrawalRequestItem(
        { appealEventLogs: [appealed] },
        'd1',
      ),
    ).toBeUndefined()
  })

  it('says nothing on the card of another defendant', () => {
    expect(
      getVerdictAppealWithdrawalRequestItem(
        { appealEventLogs: [appealed, requested] },
        'd2',
      ),
    ).toBeUndefined()
  })

  it('goes with the appeal once the office has withdrawn it', () => {
    expect(
      getVerdictAppealWithdrawalRequestItem(
        {
          appealEventLogs: [
            appealed,
            requested,
            event(
              'd1',
              AppealEventType.APPEAL_WITHDRAWN,
              '2026-06-10T10:00:00Z',
              UserRole.PUBLIC_PROSECUTOR_STAFF,
            ),
          ],
        },
        'd1',
      ),
    ).toBeUndefined()
  })

  it('says nothing without an appeal case', () => {
    expect(getVerdictAppealWithdrawalRequestItem(null, 'd1')).toBeUndefined()
  })
})
