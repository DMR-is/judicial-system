import { DefenderChoice } from '@judicial/judicial-system/types'

export class InternalDefendantResponse {
  id!: string
  defenderChoice?: DefenderChoice
  defenderName?: string
  requestedDefenderChoice?: DefenderChoice
  requestedDefenderNationalId?: string
  requestedDefenderName?: string
}
