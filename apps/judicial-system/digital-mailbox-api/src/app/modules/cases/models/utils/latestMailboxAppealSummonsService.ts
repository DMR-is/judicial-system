import { AppealSummonsService } from '../internal/internalCase.response'

type MailboxAppealSummonsService = Pick<
  AppealSummonsService,
  'externalPoliceDocumentId' | 'sentToServiceDate'
>

// Keep a single source of truth for mailbox service presence:
// external police document must exist, and newest sent-to-service date wins.
export const latestMailboxAppealSummonsService = <
  S extends MailboxAppealSummonsService,
>(
  internalCase: {
    verdictAppealCase?: { appealSummonses?: { services?: S[] }[] }
  },
  matchesParty: (service: S) => boolean,
): S | undefined => {
  return (internalCase.verdictAppealCase?.appealSummonses ?? [])
    .flatMap((summons) => summons.services ?? [])
    .filter(
      (service) =>
        Boolean(service.externalPoliceDocumentId) && matchesParty(service),
    )
    .sort(
      (a, b) =>
        new Date(b.sentToServiceDate).getTime() -
        new Date(a.sentToServiceDate).getTime(),
    )[0]
}
