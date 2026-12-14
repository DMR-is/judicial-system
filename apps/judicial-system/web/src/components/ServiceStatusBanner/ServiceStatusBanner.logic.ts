import { TIME_FORMAT } from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'
import type { Lawyer } from '@judicial/judicial-system/types'
import { VerdictServiceStatus } from '@judicial/judicial-system-web/src/graphql/schema'

export type ServedFields = {
  serviceStatus?: VerdictServiceStatus | null
  serviceDate?: string | null
  servedBy?: string | null
  comment?: string | null
}

const formatServedAt = (date: string): string =>
  `${formatDate(date)} kl. ${formatDate(date, TIME_FORMAT)}`

// Who served the document and when. Without a name the line says only when
// it was served, so it never starts with a dangling separator.
const servedByAndDate = ({ servedBy, serviceDate }: ServedFields): string => {
  const servedAt = serviceDate ? formatServedAt(serviceDate) : undefined

  if (servedBy) {
    return servedAt ? `${servedBy} - ${servedAt}` : servedBy
  }

  return servedAt ? `Birt ${servedAt}` : ''
}

// The lines that tell how a document was served on the defendant by the
// police: who served it and when, the defender it was served on and the
// comment the police recorded with an in-person service. Shared by the
// district court verdict alert and the Court of Appeals service banners so
// they read alike. Statuses each banner words its own way give undefined.
export const getServedMessages = (
  served: ServedFields,
  lawyer?: Pick<Lawyer, 'name' | 'practice'>,
): (string | null | undefined)[] | undefined => {
  switch (served.serviceStatus) {
    case VerdictServiceStatus.DEFENDER:
      return [
        servedByAndDate(served),
        `Birt fyrir verjanda${
          lawyer ? ` - ${lawyer.name} ${lawyer.practice}` : ''
        }`,
      ]
    case VerdictServiceStatus.ELECTRONICALLY:
      return [
        `Rafrænt pósthólf island.is${
          served.serviceDate ? ` - ${formatServedAt(served.serviceDate)}` : ''
        }`,
      ]
    case VerdictServiceStatus.IN_PERSON:
      return [servedByAndDate(served), served.comment]
    default:
      return undefined
  }
}

// The lawyer representing a defendant before the Court of Appeals: an appeal
// defender who has been confirmed and not waived. Anyone else, merely
// requested or declined, was never the defendant's lawyer there.
export const getSettledAppealDefenderNationalId = (defendant?: {
  appealDefenderNationalId?: string | null
  isAppealDefenderConfirmed?: boolean | null
  isAppealDefenderWaived?: boolean | null
}): string | undefined =>
  defendant?.isAppealDefenderConfirmed && !defendant.isAppealDefenderWaived
    ? defendant.appealDefenderNationalId ?? undefined
    : undefined

// The lawyer in the registry with the given national id, if any.
export const findLawyer = (
  lawyers: Lawyer[] | undefined,
  nationalId?: string | null,
): Lawyer | undefined =>
  nationalId
    ? lawyers?.find((lawyer) => lawyer.nationalId === nationalId)
    : undefined

// The served lines split into a banner's message and the lines under it,
// empty lines left out. A status with no shared wording gets the fallback.
export const getServedBannerText = (
  served: ServedFields,
  lawyer: Pick<Lawyer, 'name' | 'practice'> | undefined,
  fallback: string,
): { message: string; details: string[] } => {
  const [message, ...details] = (
    getServedMessages(served, lawyer) ?? []
  ).filter((line): line is string => Boolean(line?.trim()))

  return message ? { message, details } : { message: fallback, details: [] }
}
