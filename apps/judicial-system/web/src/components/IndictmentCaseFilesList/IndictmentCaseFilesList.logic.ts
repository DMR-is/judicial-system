import {
  formatDate,
  normalizeAndFormatNationalId,
} from '@judicial/judicial-system/formatters'
import type { EnforcedVerdict } from '@judicial/judicial-system/types'
import {
  getEnforcedVerdict,
  isCourtOfAppealsUser,
  isDefenceUser,
  isDistrictCourtUser,
  isProsecutionUser,
} from '@judicial/judicial-system/types'
import type {
  MergedCase,
  WorkingCase,
} from '@judicial/judicial-system-web/src/components'
import type {
  Defendant,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { isNonEmptyArray } from '@judicial/judicial-system-web/src/utils/arrayHelpers'

// The list renders the working case and, through
// ConnectedCaseFilesAccordionItem, each case merged into it. A merged case is
// fetched with fewer fields, so the type is what the two have in common. Fields
// only the working case carries are optional: a merged case has no split cases
// of its own in the payload, no originalAncestorId, and its indictment row is
// named without a date.
export type CaseFilesListCase = MergedCase &
  Partial<
    Pick<
      WorkingCase,
      | 'caseSentToCourtDate'
      | 'splitCases'
      | 'indictmentHash'
      | 'originalAncestorId'
      | 'verdictAppealCase'
    >
  >

// Every subpoena on the case and on the cases split from it, each with the
// defendant it was issued to. A defence user only gets the ones for
// defendants they are the confirmed defender of.
export const getVisibleSubpoenas = (
  workingCase: CaseFilesListCase,
  user?: User,
) => {
  const allSubpoenas = [
    ...(workingCase.defendants?.flatMap((defendant) =>
      (defendant.subpoenas ?? []).map((subpoena) => ({
        defendant,
        subpoena,
        caseId: workingCase.id,
      })),
    ) ?? []),
    ...(workingCase.splitCases?.flatMap((splitCase) =>
      (splitCase.defendants ?? []).flatMap((defendant) =>
        (defendant.subpoenas ?? []).map((subpoena) => ({
          defendant,
          subpoena,
          caseId: workingCase.id,
        })),
      ),
    ) ?? []),
  ]

  if (!isDefenceUser(user)) {
    return allSubpoenas
  }

  const normalizedUserNationalId = normalizeAndFormatNationalId(
    user?.nationalId ?? '',
  )

  return allSubpoenas.filter(
    ({ defendant }) =>
      defendant.isDefenderChoiceConfirmed &&
      defendant.defenderNationalId &&
      normalizedUserNationalId.includes(defendant.defenderNationalId),
  )
}

export const shouldShowPoliceDigitalCaseFilesSection = (
  user: User | undefined,
  digitalCaseFiles: unknown[] | null | undefined,
  digitalCaseFilesLoading: boolean,
): boolean =>
  (isProsecutionUser(user) ||
    isDistrictCourtUser(user) ||
    isCourtOfAppealsUser(user)) &&
  (digitalCaseFilesLoading || isNonEmptyArray(digitalCaseFiles))

// Other file categories (e.g. civil claims) can make the surrounding
// showFiles block render before the indictment reaches court. The
// "Innsend gögn" section is only for post-submission uploads, so keep
// it off until there are such files or the parent forces the empty
// table (prosecutor/court after send).
export const shouldShowUploadedCaseFilesSection = (
  uploadedCaseFilesCount: number,
  forceDisplayAdditionalFiles: boolean,
): boolean => uploadedCaseFilesCount > 0 || forceDisplayAdditionalFiles

// Temporary: for a few indictment cases the court uploaded the real case
// material as other documents, so defenders should not see the generated
// case-files-record PDF. Also covers cases split from these (matched via
// originalAncestorId). Add case ids here (including any on dev used to
// verify) and remove the list once the exception is no longer needed.
export const CASE_IDS_HIDING_CASE_FILES_RECORD_FROM_DEFENDERS: string[] = [
  '6528b088-fdf0-4da5-be87-a01ad83bfa92',
  '3e72842f-577d-402f-ba42-88801d6f2fb9',
  'f06635a2-6935-4a65-ae7f-ae8ad0135609',
]

export const shouldHideCaseFilesRecordFromDefender = (
  caseId: string,
  user?: User,
  originalAncestorId?: string | null,
  hiddenCaseIds: readonly string[] = CASE_IDS_HIDING_CASE_FILES_RECORD_FROM_DEFENDERS,
): boolean =>
  isDefenceUser(user) &&
  (hiddenCaseIds.includes(caseId) ||
    (originalAncestorId !== undefined &&
      originalAncestorId !== null &&
      hiddenCaseIds.includes(originalAncestorId)))

// Replacement uploads store `{ replaced: true }` in indictmentHash. Generated
// freezes do not, so they keep the sent-to-court date in the display name.
export const isReplacedIndictmentPdf = (
  indictmentHash?: string | null,
): boolean => {
  if (!indictmentHash) {
    return false
  }

  try {
    const parsed = JSON.parse(indictmentHash) as { replaced?: unknown }

    return parsed.replaced === true
  } catch {
    return false
  }
}

export const getIndictmentPdfDisplayName = (
  workingCase: CaseFilesListCase,
): string => {
  const withDate =
    !isReplacedIndictmentPdf(workingCase.indictmentHash) &&
    workingCase.caseSentToCourtDate
      ? ` ${formatDate(workingCase.caseSentToCourtDate)}`
      : ''

  return `Ákæra${withDate}.pdf`
}

// Whether a defendant's court of appeals verdict has a service certificate to
// show. As for the district verdict, a certificate exists only once the
// police have the verdict and report it served.
export const hasAppealVerdictServiceCertificate = (
  defendant: Pick<Defendant, 'id'> & Partial<Pick<Defendant, 'appealVerdicts'>>,
): boolean => {
  const appealVerdict = defendant.appealVerdicts?.[0]

  return Boolean(
    appealVerdict?.serviceDate && appealVerdict.externalPoliceDocumentId,
  )
}

export const getAppealVerdictServiceCertificateFileName = (
  defendant: Partial<Pick<Defendant, 'name'>>,
): string =>
  `${['Birtingarvottorð Landsréttar', defendant.name]
    .filter(Boolean)
    .join(' ')}.pdf`

// When the case was last sent to the prison administration on the given
// verdict: the newest send of a defendant enforced on it. Each verdict has its
// own document, so a co-defendant later sent on the court of appeals verdict
// does not move the date of the district court verdict's document.
export const getSentToPrisonAdminDate = (
  workingCase: Pick<CaseFilesListCase, 'defendants' | 'verdictAppealCase'>,
  verdict: EnforcedVerdict,
): Date | undefined => {
  const sentToPrisonAdminDate = workingCase.defendants
    ?.filter(
      (defendant) =>
        getEnforcedVerdict(workingCase.verdictAppealCase, defendant) ===
        verdict,
    )
    .map((defendant) => defendant.sentToPrisonAdminDate)
    .filter((date): date is string => Boolean(date))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0]

  return sentToPrisonAdminDate ? new Date(sentToPrisonAdminDate) : undefined
}

export const getAppealVerdictSentToPrisonAdminFileName = (
  sentToPrisonAdminDate: Date,
): string =>
  `Dómur Landsréttar til fullnustu ${formatDate(sentToPrisonAdminDate)}.pdf`
