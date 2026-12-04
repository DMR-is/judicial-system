import { getServiceStatusText } from '@judicial/judicial-system/formatters'
import type { ServiceStatus } from '@judicial/judicial-system-web/src/graphql/schema'

export const mapServiceStatusTitle = (status?: ServiceStatus | null): string =>
  status ? getServiceStatusText(status) : 'Óbirt'
