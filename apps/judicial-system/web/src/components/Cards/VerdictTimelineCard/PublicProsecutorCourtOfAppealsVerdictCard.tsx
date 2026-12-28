import type { FC } from 'react'
import { useContext } from 'react'
import { useRouter } from 'next/router'

import { PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_SEND_TO_PRISON_ADMIN_ROUTE } from '@judicial/judicial-system/consts'
import {
  isPublicProsecutionOfficeUser,
  isPublicProsecutionUser,
} from '@judicial/judicial-system/types'
import ContextMenuCard from '@judicial/judicial-system-web/src/components/Cards/ContextMenuCard/ContextMenuCard'
import type { ContextMenuItem } from '@judicial/judicial-system-web/src/components/ContextMenu/ContextMenu'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'

import DefendantVerdictCardTitle from './DefendantVerdictCardTitle'
import {
  canSendCourtOfAppealsVerdictToPrisonAdmin,
  getCourtOfAppealsVerdictEyebrow,
  getPublicProsecutorCourtOfAppealsVerdictItems,
} from './PublicProsecutorCourtOfAppealsVerdictCard.logic'
import useVerdictEnforcementActions from './useVerdictEnforcementActions'
import VerdictTimelineBody from './VerdictTimelineBody'

interface Props {
  defendant: Defendant
  // The last day the prosecution can take the Court of Appeals' verdict or
  // ruling to the Supreme Court.
  prosecutionAppealDeadline?: Date
}

/**
 * The public prosecution office's card for the Court of Appeals' verdict on a
 * defendant who appealed, or was appealed against. The verdict is the one in
 * force, so this is where the office keeps track of its enforcement.
 */
const PublicProsecutorCourtOfAppealsVerdictCard: FC<Props> = (props) => {
  const { defendant, prosecutionAppealDeadline } = props
  const { user } = useContext(UserContext)
  const { workingCase } = useContext(FormContext)
  const router = useRouter()
  const enforcementActions = useVerdictEnforcementActions(defendant)
  const appealRulingType = workingCase.verdictAppealCase?.appealRulingType

  const sendToPrisonAdmin: ContextMenuItem | undefined =
    canSendCourtOfAppealsVerdictToPrisonAdmin(workingCase, defendant)
      ? {
          title: 'Senda til fullnustu',
          onClick: () => {
            router.push(
              `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_SEND_TO_PRISON_ADMIN_ROUTE}/${workingCase.id}/${defendant.id}`,
            )
          },
        }
      : undefined

  const contextMenuItems = [
    enforcementActions.registerInPoliceSystem,
    sendToPrisonAdmin,
    enforcementActions.revokeSendToPrisonAdmin,
    enforcementActions.closeWithoutEnforcement,
    enforcementActions.acquittal,
    enforcementActions.appealPermission,
  ].filter((item): item is ContextMenuItem => Boolean(item))

  return (
    <>
      <ContextMenuCard
        title={<DefendantVerdictCardTitle defendant={defendant} />}
        menuLabel={`Valmynd fyrir ${defendant.name}`}
        contextMenuItems={contextMenuItems}
      >
        <VerdictTimelineBody
          eyebrow={getCourtOfAppealsVerdictEyebrow(appealRulingType)}
          items={getPublicProsecutorCourtOfAppealsVerdictItems(
            defendant,
            prosecutionAppealDeadline,
            isPublicProsecutionOfficeUser(user) ||
              isPublicProsecutionUser(user),
            appealRulingType,
          )}
        />
      </ContextMenuCard>
      {enforcementActions.modal}
    </>
  )
}

export default PublicProsecutorCourtOfAppealsVerdictCard
