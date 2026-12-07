import type { FC } from 'react'
import { useContext } from 'react'

import type { TagVariant } from '@judicial/island-ui/core'
import { Tag } from '@judicial/island-ui/core'
import { getAppealResultTextByValue } from '@judicial/judicial-system/formatters'
import { tables } from '@judicial/judicial-system-web/messages'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import {
  AppealCaseRulingDecision,
  AppealCaseState,
  InstitutionType,
} from '@judicial/judicial-system-web/src/graphql/schema'

interface Props {
  appealState?: AppealCaseState | null
  appealRulingDecision?: AppealCaseRulingDecision | null
  appealCaseNumber?: string | null
}

const TagAppealState: FC<Props> = ({
  appealRulingDecision,
  appealState,
  appealCaseNumber,
}) => {
  const { user } = useContext(UserContext)

  const getTagVariantForAppealState = (
    state?: AppealCaseState | null,
    ruling?: AppealCaseRulingDecision | null,
  ):
    | {
        color: TagVariant
        text: string
      }
    | undefined => {
    if (state === AppealCaseState.WITHDRAWN) {
      return {
        color: 'red',
        text: tables.withdrawnTag,
      }
    }
    if (state === AppealCaseState.APPEALED) {
      return {
        color: 'red',
        text: tables.appealDate,
      }
    }
    if (state === AppealCaseState.RECEIVED) {
      if (
        user?.institution?.type === InstitutionType.COURT_OF_APPEALS &&
        !appealCaseNumber
      ) {
        return {
          color: 'purple',
          text: tables.newTag,
        }
      } else
        return {
          color: 'darkerBlue',
          text: tables.receivedTag,
        }
    }
    if (state === AppealCaseState.COMPLETED) {
      return {
        color:
          ruling === AppealCaseRulingDecision.ACCEPTING
            ? 'mint'
            : ruling === AppealCaseRulingDecision.CHANGED ||
              ruling === AppealCaseRulingDecision.CHANGED_SIGNIFICANTLY ||
              ruling === AppealCaseRulingDecision.REPEAL ||
              ruling === AppealCaseRulingDecision.DISCONTINUED
            ? 'rose'
            : 'blueberry',
        text: getAppealResultTextByValue(ruling),
      }
    }

    return undefined
  }

  const tagVariantRuling = getTagVariantForAppealState(
    appealState,
    appealRulingDecision,
  )

  if (!tagVariantRuling) return null

  return (
    <Tag variant={tagVariantRuling?.color} outlined disabled truncate>
      {tagVariantRuling.text}
    </Tag>
  )
}

export default TagAppealState
