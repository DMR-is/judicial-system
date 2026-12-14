// The lines a successful service banner shows under its date: who served the
// document and the comment the police recorded with the service, when given.
export const getServedDetails = (
  servedBy?: string | null,
  comment?: string | null,
): string[] => {
  const details: string[] = []

  if (servedBy?.trim()) {
    details.push(`Birtingaraðili: ${servedBy.trim()}`)
  }

  if (comment?.trim()) {
    details.push(`Athugasemd: ${comment.trim()}`)
  }

  return details
}
