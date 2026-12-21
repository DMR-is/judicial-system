import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'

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
          toast.error(errors.createIndictmentCount, {
            context: `case ${caseId}`,
            reason: 'no data',
          })
        }

        return data?.createIndictmentCount
      } catch (error) {
        toast.error(errors.createIndictmentCount, {
          context: `case ${caseId}`,
          error,
        })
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
          // Nothing is shown to the user here, so the toast does not log it.
          // An answer that says the count was not deleted is told apart from
          // no answer at all. Forwarded to Datadog by the browser-logs SDK.
          console.error(
            `Indictment count was not deleted (count ${indictmentCountId} of case ${caseId}): ${
              data?.deleteIndictmentCount ? 'deleted: false' : 'no data'
            }`,
          )
        }

        return deleted
      } catch (error) {
        toast.error(errors.deleteIndictmentCount, {
          context: `count ${indictmentCountId} of case ${caseId}`,
          error,
        })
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
          toast.error(errors.updateIndictmentCount, {
            context: `count ${indictmentCountId} of case ${caseId}`,
            reason: 'no data',
          })
        }

        return data?.updateIndictmentCount
      } catch (error) {
        toast.error(errors.updateIndictmentCount, {
          context: `count ${indictmentCountId} of case ${caseId}`,
          error,
        })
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
          toast.error('Upp kom villa við að endurraða ákæruliðum', {
            context: `case ${caseId}`,
            reason: 'no data',
          })
          return
        }

        return data?.reorderIndictmentCounts
      } catch (error) {
        toast.error('Upp kom villa við að endurraða ákæruliðum', {
          context: `case ${caseId}`,
          error,
        })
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
