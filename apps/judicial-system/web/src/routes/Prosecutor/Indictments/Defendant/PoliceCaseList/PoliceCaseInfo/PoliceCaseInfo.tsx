import type { FC } from 'react'
import { useContext, useEffect, useMemo, useRef } from 'react'

import { Box } from '@judicial/island-ui/core'
import type { Item } from '@judicial/judicial-system-web/src/components'
import {
  FormContext,
  SelectableList,
} from '@judicial/judicial-system-web/src/components'
import type { PoliceCaseInfo as TPoliceCaseInfo } from '@judicial/judicial-system-web/src/graphql/schema'
import { CaseOrigin } from '@judicial/judicial-system-web/src/graphql/schema'

import { usePoliceCaseInfoQuery } from './policeCaseInfo.generated'
import { strings } from './PoliceCaseInfo.strings'

interface Props {
  onPoliceCaseInfoLoaded: (policeCaseInfo: TPoliceCaseInfo[]) => void
  onAddPoliceCaseInfo: (policeCaseInfo: TPoliceCaseInfo[]) => void
}

export const PoliceCaseInfo: FC<Props> = ({
  onPoliceCaseInfoLoaded,
  onAddPoliceCaseInfo,
}) => {
  const { workingCase } = useContext(FormContext)

  const { data, loading, error } = usePoliceCaseInfoQuery({
    variables: { input: { caseId: workingCase.id } },
    skip: workingCase.origin !== CaseOrigin.LOKE,
    fetchPolicy: 'no-cache',
    errorPolicy: 'all',
  })

  // The parent passes a new callback on every render, so the latest one is
  // kept in a ref and only a new result calls it.
  const onPoliceCaseInfoLoadedRef = useRef(onPoliceCaseInfoLoaded)

  useEffect(() => {
    onPoliceCaseInfoLoadedRef.current = onPoliceCaseInfoLoaded
  })

  // Runs for every result without an error, refetched ones included. `data`
  // and `error` keep their identity until the query delivers a new result.
  useEffect(() => {
    if (error || !data?.policeCaseInfo) {
      return
    }

    onPoliceCaseInfoLoadedRef.current(data.policeCaseInfo)
  }, [data, error])

  const policeCaseInfo = useMemo(() => {
    if (!data || !data.policeCaseInfo) {
      return []
    }

    // Sort modifies an array in place, so we create a copy first
    const sorted = [...data.policeCaseInfo].sort((a, b) => {
      const aDate = a.date
      const bDate = b.date

      // We want missing dates to be at the end of the list
      if (aDate === undefined || aDate === null) {
        return bDate === undefined || bDate === null ? 0 : 1
      }

      if (bDate === undefined || bDate === null) {
        return -1
      }

      return aDate !== bDate ? (aDate < bDate ? -1 : 1) : 0
    })

    return sorted
  }, [data])

  const availablePoliceCases = useMemo(() => {
    return policeCaseInfo.filter(
      (caseInfo) =>
        !workingCase.policeCaseNumbers?.includes(caseInfo.policeCaseNumber),
    )
  }, [policeCaseInfo, workingCase.policeCaseNumbers])

  const handleAddPoliceCaseInfo = (selectedItems: Item[]) => {
    const policeCases = selectedItems.flatMap((item) => {
      const policeCase = availablePoliceCases?.find(
        (p) => p.policeCaseNumber === item.name,
      )

      return policeCase ? [policeCase] : []
    })

    onAddPoliceCaseInfo(policeCases)
  }

  return (
    <Box marginBottom={5}>
      <SelectableList
        items={availablePoliceCases?.map((availablePoliceCase) => ({
          id: availablePoliceCase.policeCaseNumber,
          name: availablePoliceCase.policeCaseNumber,
        }))}
        CTAButton={{
          label: strings.selectNumbersButton,
          onClick: handleAddPoliceCaseInfo,
        }}
        isLoading={loading}
        errorMessage={error ? strings.errorMessage : undefined}
        successMessage={
          availablePoliceCases?.length === 0
            ? strings.allNumbersSelected
            : undefined
        }
      />
    </Box>
  )
}
