import max from 'date-fns/max'

// The latest of the given dates, skipping the ones that are missing, or
// undefined when none is given.
export const getLatestDate = (
  dates: (string | null | undefined)[],
): Date | undefined => {
  const given = dates.filter((date): date is string => Boolean(date))

  return given.length > 0 ? max(given.map((date) => new Date(date))) : undefined
}
