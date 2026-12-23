import { resolveAppealCaseName } from '@judicial/judicial-system/formatters'
import type {
  AppealCase,
  Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'

/**
 * What the Court of Appeals calls a verdict appeal.
 *
 * The court has a name of its own for the appeal from the moment it registers
 * its case number: the name of the appeal summons, kept as the court's, or
 * the one the court gives instead. Before that, and for an appeal registered
 * without one, the appeal goes by the name the public prosecution office
 * issued the summons with, and an older appeal that has none by every accused
 * in the case - the same fallback the letter of appointment uses. The court's
 * name is only ever read here: the summons keeps the name it was issued with.
 *
 * An empty name of the court's own is returned as it is rather than read
 * through. It is never stored, so it is the field cleared on the registration
 * screen and not yet filled in again, which is what holds that step.
 */
export const getCourtOfAppealsCaseName = (
  appealCase:
    | Pick<AppealCase, 'courtOfAppealsCaseName' | 'caseName'>
    | undefined
    | null,
  defendants: Pick<Defendant, 'name'>[] | undefined | null,
): string => {
  const ownCaseName = appealCase?.courtOfAppealsCaseName

  if (ownCaseName !== undefined && ownCaseName !== null) {
    return ownCaseName
  }

  return resolveAppealCaseName(
    appealCase?.caseName,
    (defendants ?? []).map((defendant) => defendant.name),
    { decline: true },
  )
}
