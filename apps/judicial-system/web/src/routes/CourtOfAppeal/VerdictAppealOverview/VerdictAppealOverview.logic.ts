import { formatDate } from '@judicial/judicial-system/formatters'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'

/**
 * The lines under the page title: which case this is, when it was decided and
 * when the Court of Appeals received the appeal of it.
 *
 * A line is left out rather than shown empty when its date is missing, so the
 * header says only what is known: the received line appears once the court has
 * registered its case number for the appeal, and the page opens on an appeal
 * that has barely begun as readily as on a finished one.
 */
export const getVerdictAppealOverviewHeaderLines = (
  theCase: Pick<
    WorkingCase,
    'courtCaseNumber' | 'rulingDate' | 'verdictAppealCase'
  >,
): string[] => {
  const lines: string[] = []

  if (theCase.courtCaseNumber) {
    lines.push(`Héraðsdómsmál ${theCase.courtCaseNumber}`)
  }

  if (theCase.rulingDate) {
    lines.push(`Dómsuppkvaðning ${formatDate(theCase.rulingDate, 'PPP')}`)
  }

  const receivedDate = theCase.verdictAppealCase?.appealReceivedByCourtDate

  if (receivedDate) {
    lines.push(`Áfrýjun barst Landsrétti ${formatDate(receivedDate, 'PPP')}`)
  }

  return lines
}
