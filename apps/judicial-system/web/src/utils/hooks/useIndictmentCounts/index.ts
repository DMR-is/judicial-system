import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import { ApolloError } from '@apollo/client'

import { errors } from '@judicial/judicial-system-web/messages'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  Offense,
  UpdateIndictmentCountInput,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import { normalizeBlankStrings } from '../../formatters'
import { useCreateIndictmentCountMutation } from './createIndictmentCount.generated'
import { useDeleteIndictmentCountMutation } from './deleteIndictmentCount.generated'
import { useReorderIndictmentCountsMutation } from './reorderIndictmentCounts.generated'
import { useUpdateIndictmentCountMutation } from './updateIndictmentCount.generated'

export type UpdateIndictmentCount = Omit<
  UpdateIndictmentCountInput,
  'caseId' | 'indictmentCountId'
>

export type UpdateIndictmentCountState = UpdateIndictmentCount & {
  offenses?: Offense[] | null
}

// Describes a caught value for the log without any case content. An
// ApolloError's own message repeats the server's GraphQL error messages, and
// one that rejects a variable quotes the input it was given, so only the
// error codes are named. A network error's message is the browser's or the
// status code. A thrown value that is not an Error could be anything, so
// only its type is named.
const describeError = (error: unknown) => {
  if (error instanceof ApolloError) {
    const codes = error.graphQLErrors.map(
      (graphQLError) => graphQLError.extensions?.code ?? 'no code',
    )
    const network = error.networkError
      ? `${error.networkError.name}: ${error.networkError.message}`
      : 'none'

    return `ApolloError (GraphQL error codes: ${
      codes.join(', ') || 'none'
    }; network error: ${network})`
  }

  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : `non-Error value of type ${typeof error}`
}

// Both are forwarded to Datadog by the browser-logs SDK. The toast alone
// only says that the user saw an error, not why. Never pass case content,
// only ids.
const logNoData = (action: string, target: string) => {
  console.error(`Indictment count ${action} returned no data for ${target}`)
}

const logThrown = (action: string, target: string, error: unknown) => {
  console.error(
    `Indictment count ${action} threw for ${target}: ${describeError(error)}`,
  )
}

const useIndictmentCounts = () => {
  const [createIndictmentCountMutation] = useCreateIndictmentCountMutation()
  const [updateIndictmentCountMutation] = useUpdateIndictmentCountMutation()
  const [deleteIndictmentCountMutation] = useDeleteIndictmentCountMutation()
  const [reorderIndictmentCountsMutation] = useReorderIndictmentCountsMutation()

  const createIndictmentCount = useCallback(
    async (caseId: string) => {
      try {
        const { data } = await createIndictmentCountMutation({
          variables: { input: { caseId } },
        })

        if (!data) {
          logNoData('create', `case ${caseId}`)
          toast.error(errors.createIndictmentCount)
        }

        return data?.createIndictmentCount
      } catch (error) {
        logThrown('create', `case ${caseId}`, error)
        toast.error(errors.createIndictmentCount)
      }
    },
    [createIndictmentCountMutation],
  )

  const deleteIndictmentCount = useCallback(
    async (caseId: string, indictmentCountId: string) => {
      try {
        const { data } = await deleteIndictmentCountMutation({
          variables: { input: { caseId, indictmentCountId } },
        })

        const deleted = data?.deleteIndictmentCount?.deleted

        if (!deleted) {
          logNoData('delete', `count ${indictmentCountId} of case ${caseId}`)
        }

        return deleted
      } catch (error) {
        logThrown(
          'delete',
          `count ${indictmentCountId} of case ${caseId}`,
          error,
        )
        toast.error(errors.deleteIndictmentCount)
      }
    },
    [deleteIndictmentCountMutation],
  )

  const updateIndictmentCount = useCallback(
    async (
      caseId: string,
      indictmentCountId: string,
      update: UpdateIndictmentCount,
    ) => {
      try {
        const { data } = await updateIndictmentCountMutation({
          variables: {
            input: {
              indictmentCountId,
              caseId,
              ...normalizeBlankStrings(update),
            },
          },
        })

        if (!data) {
          logNoData('update', `count ${indictmentCountId} of case ${caseId}`)
          toast.error(errors.updateIndictmentCount)
        }

        return data?.updateIndictmentCount
      } catch (error) {
        logThrown(
          'update',
          `count ${indictmentCountId} of case ${caseId}`,
          error,
        )
        toast.error(errors.updateIndictmentCount)
      }
    },
    [updateIndictmentCountMutation],
  )

  const reorderIndictmentCounts = useCallback(
    async (caseId: string, counts: { id: string; displayOrder: number }[]) => {
      try {
        const { data } = await reorderIndictmentCountsMutation({
          variables: { input: { caseId, counts } },
        })

        if (!data) {
          logNoData('reorder', `case ${caseId}`)
          toast.error('Upp kom villa við að endurraða ákæruliðum')
          return
        }

        return data?.reorderIndictmentCounts
      } catch (error) {
        logThrown('reorder', `case ${caseId}`, error)
        toast.error('Upp kom villa við að endurraða ákæruliðum')
      }
    },
    [reorderIndictmentCountsMutation],
  )

  const updateIndictmentCountState = useCallback(
    (
      indictmentCountId: string,
      update: UpdateIndictmentCountState,
      setWorkingCase: Dispatch<SetStateAction<WorkingCase>>,
    ) => {
      setWorkingCase((prevWorkingCase) => {
        if (!prevWorkingCase.indictmentCounts) {
          return prevWorkingCase
        }

        const indictmentCountIndexToUpdate =
          prevWorkingCase.indictmentCounts.findIndex(
            (indictmentCount) => indictmentCount.id === indictmentCountId,
          )

        const newIndictmentCounts = [...prevWorkingCase.indictmentCounts]

        newIndictmentCounts[indictmentCountIndexToUpdate] = {
          ...newIndictmentCounts[indictmentCountIndexToUpdate],
          ...update,
        }

        return { ...prevWorkingCase, indictmentCounts: newIndictmentCounts }
      })
    },
    [],
  )

  return {
    updateIndictmentCount,
    createIndictmentCount,
    deleteIndictmentCount,
    reorderIndictmentCounts,
    updateIndictmentCountState,
  }
}

export default useIndictmentCounts
