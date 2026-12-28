import { formatDate } from '@judicial/judicial-system/formatters'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'

const formatOpened = (date: string) => formatDate(date, 'PPPp')

const getEarliestDate = (dates: string[]) =>
  [...dates].sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0]

/**
 * What the banner says about the defence having opened the case, or undefined
 * when there is nothing to tell. Defendants are only named when the case has
 * several, and only those whose current defender has opened it. A case can be
 * opened without any being named: by a victim's lawyer, or before openings were
 * recorded per defendant.
 */
export const getOpenedByDefenderMessage = (
  workingCase: Pick<WorkingCase, 'openedByDefender' | 'defendants'>,
): string | undefined => {
  const defendants = workingCase.defendants ?? []

  const openings =
    defendants.length > 1
      ? defendants.flatMap(
          ({ name, defenderNationalId, openedByDefenderDate }) =>
            openedByDefenderDate
              ? [
                  {
                    name: name || 'Nafn ekki skráð',
                    defenderNationalId,
                    date: openedByDefenderDate,
                  },
                ]
              : [],
        )
      : []

  if (openings.length === 0) {
    return workingCase.openedByDefender
      ? `Verjandi hefur opnað málið í Réttarvörslugátt ${formatOpened(
          workingCase.openedByDefender,
        )}.`
      : undefined
  }

  const defenders = new Set(
    openings.map((opening) => opening.defenderNationalId),
  )

  if (defenders.size === 1) {
    const when = formatOpened(
      getEarliestDate(openings.map((opening) => opening.date)),
    )
    const names = openings.map((opening) => opening.name).join(', ')

    return `Verjandi eftirfarandi varnaraðila hefur opnað málið í Réttarvörslugátt ${when}: ${names}`
  }

  const namesWithDates = openings
    .map((opening) => `${opening.name} (${formatOpened(opening.date)})`)
    .join(', ')

  return `Verjendur eftirfarandi varnaraðila hafa opnað málið í Réttarvörslugátt: ${namesWithDates}`
}
