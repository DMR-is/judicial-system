import type { ReactNode } from 'react'
import { useContext, useState } from 'react'
import { AnimatePresence } from 'motion/react'

import { Box } from '@judicial/island-ui/core'
import { formatDate } from '@judicial/judicial-system/formatters'
import { core } from '@judicial/judicial-system-web/messages'
import type { ContextMenuItem } from '@judicial/judicial-system-web/src/components/ContextMenu/ContextMenu'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import InputDate from '@judicial/judicial-system-web/src/components/Inputs/InputDate'
import Modal from '@judicial/judicial-system-web/src/components/Modals/Modal/Modal'
import {
  CaseIndictmentRulingDecision,
  type Defendant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  formatDateForServer,
  useAppealVerdict,
  useDefendants,
} from '@judicial/judicial-system-web/src/utils/hooks'
import useVerdict from '@judicial/judicial-system-web/src/utils/hooks/useVerdict'

import {
  canUpdateSupremeCourtAppeal,
  isAcquittedByPublicProsecutionOffice,
  isAppealedToSupremeCourt,
  isAppealVerdictInEffectForDefendant,
  parseSupremeCourtAppealDate,
} from './VerdictTimelineCard.logic'

type EnforcementModal =
  | 'REVOKE_SEND_TO_PRISON_ADMIN'
  | 'CLOSE_WITHOUT_ENFORCEMENT'
  | 'REGISTER_SUPREME_COURT_APPEAL'

interface VerdictEnforcementActions {
  registerInPoliceSystem: ContextMenuItem
  // Each of these is undefined when it does not apply to the defendant.
  revokeSendToPrisonAdmin?: ContextMenuItem
  closeWithoutEnforcement?: ContextMenuItem
  acquittal?: ContextMenuItem
  appealPermission?: ContextMenuItem
  supremeCourtAppeal?: ContextMenuItem
  // The modals the items above open. Render it beside the card.
  modal: ReactNode
}

/**
 * The menu items the public prosecution office uses to keep track of a
 * defendant's verdict once it is in force, shared by the district court and
 * Court of Appeals verdict cards: registering it in LÖKE, closing the case
 * without enforcement, revoking it from the prison administration,
 * registering an acquittal, registering a request for leave to appeal and
 * registering an appeal to the supreme court.
 */
const useVerdictEnforcementActions = (
  defendant: Defendant,
): VerdictEnforcementActions => {
  const { verdict } = defendant
  const { workingCase, setWorkingCase } = useContext(FormContext)
  const { setAndSendDefendantToServer, updateDefendant, isUpdatingDefendant } =
    useDefendants()
  const { setAndSendVerdictToServer } = useVerdict()
  const {
    setAndSendAppealVerdictAcquittalToServer,
    setAndSendAppealVerdictSupremeCourtAppealToServer,
    isUpdatingSupremeCourtAppeal,
  } = useAppealVerdict()

  const isFine =
    workingCase.indictmentRulingDecision === CaseIndictmentRulingDecision.FINE

  const isAcquitted = isAcquittedByPublicProsecutionOffice(
    workingCase,
    defendant,
  )

  const [modalVisible, setModalVisible] = useState<EnforcementModal>()
  // The date as it is typed, dd.mm.yyyy.
  const [supremeCourtAppealDateInput, setSupremeCourtAppealDateInput] =
    useState<string>('')

  const registerInPoliceSystem: ContextMenuItem = {
    title: defendant.publicProsecutorIsRegisteredInPoliceSystem
      ? 'Afskrá í LÖKE'
      : 'Skráð í LÖKE',
    onClick: () => {
      setAndSendDefendantToServer(
        {
          caseId: workingCase.id,
          defendantId: defendant.id,
          publicProsecutorIsRegisteredInPoliceSystem:
            !defendant.publicProsecutorIsRegisteredInPoliceSystem,
        },
        setWorkingCase,
      )
    },
  }

  const revokeSendToPrisonAdmin: ContextMenuItem | undefined =
    defendant.isSentToPrisonAdmin
      ? {
          title: 'Afturkalla úr fullnustu',
          onClick: () => setModalVisible('REVOKE_SEND_TO_PRISON_ADMIN'),
        }
      : undefined

  const closeWithoutEnforcement: ContextMenuItem | undefined =
    !defendant.isSentToPrisonAdmin && !defendant.isClosedWithoutEnforcement
      ? {
          title: 'Ljúka máli án fullnustu',
          onClick: () => setModalVisible('CLOSE_WITHOUT_ENFORCEMENT'),
        }
      : undefined

  // The acquittal is recorded on the verdict that counts for the defendant: the
  // Court of Appeals verdict once it is in effect, else the district court one.
  const acquittal: ContextMenuItem | undefined =
    Boolean(verdict) &&
    !isFine &&
    !defendant.isSentToPrisonAdmin &&
    !defendant.isClosedWithoutEnforcement &&
    !verdict?.defendantHasRequestedAppeal
      ? {
          title: `${isAcquitted ? 'Afskrá' : 'Skrá'} sýknudóm`,
          onClick: () => {
            const update = {
              caseId: workingCase.id,
              defendantId: defendant.id,
              isAcquittedByPublicProsecutionOffice: !isAcquitted,
            }

            if (isAppealVerdictInEffectForDefendant(workingCase, defendant)) {
              setAndSendAppealVerdictAcquittalToServer(update, setWorkingCase)
              return
            }

            setAndSendVerdictToServer(update, setWorkingCase)
          },
        }
      : undefined

  const appealPermission: ContextMenuItem | undefined =
    Boolean(verdict) && !isAcquitted && !defendant.isClosedWithoutEnforcement
      ? {
          title: `${
            verdict?.defendantHasRequestedAppeal ? 'Afskrá' : 'Skrá'
          } áfrýjunarleyfi`,
          onClick: () => {
            setAndSendVerdictToServer(
              {
                caseId: workingCase.id,
                defendantId: defendant.id,
                defendantHasRequestedAppeal:
                  !verdict?.defendantHasRequestedAppeal,
              },
              setWorkingCase,
            )
          },
        }
      : undefined

  const isMarkedAsAppealed = isAppealedToSupremeCourt(defendant)

  const supremeCourtAppeal: ContextMenuItem | undefined =
    canUpdateSupremeCourtAppeal(workingCase, defendant)
      ? {
          title: `${isMarkedAsAppealed ? 'Afskrá' : 'Skrá'} áfrýjun dómfellda`,
          onClick: () => {
            if (!isMarkedAsAppealed) {
              // The field starts on today, the likeliest date to register.
              setSupremeCourtAppealDateInput(formatDate(new Date()) ?? '')
              setModalVisible('REGISTER_SUPREME_COURT_APPEAL')
              return
            }

            setAndSendAppealVerdictSupremeCourtAppealToServer(
              {
                caseId: workingCase.id,
                defendantId: defendant.id,
                appealDate: null,
              },
              setWorkingCase,
            )
          },
        }
      : undefined

  const supremeCourtAppealDate = parseSupremeCourtAppealDate(
    supremeCourtAppealDateInput,
    new Date(),
  )

  const registerSupremeCourtAppeal = async () => {
    if (!supremeCourtAppealDate) {
      return
    }

    const registered = await setAndSendAppealVerdictSupremeCourtAppealToServer(
      {
        caseId: workingCase.id,
        defendantId: defendant.id,
        appealDate: formatDateForServer(supremeCourtAppealDate),
      },
      setWorkingCase,
    )

    if (registered) {
      setModalVisible(undefined)
    }
  }

  const modal = (
    <>
      <AnimatePresence>
        {modalVisible === 'REGISTER_SUPREME_COURT_APPEAL' && (
          <Modal
            title="Skrá áfrýjun dómfellda"
            text={`Skráðu hvenær ${
              defendant.name ?? 'dómfelldi'
            } áfrýjaði dómi Landsréttar til Hæstaréttar.`}
            buttons={[
              {
                text: core.cancel,
                onClick: () => setModalVisible(undefined),
                variant: 'ghost',
              },
              {
                text: 'Skrá áfrýjun',
                onClick: registerSupremeCourtAppeal,
                isDisabled: !supremeCourtAppealDate,
                isLoading: isUpdatingSupremeCourtAppeal,
              },
            ]}
            onClose={() => setModalVisible(undefined)}
          >
            <Box marginBottom={3}>
              <InputDate
                label="Dagsetning áfrýjunar"
                value={supremeCourtAppealDateInput}
                onChange={setSupremeCourtAppealDateInput}
                onBlur={setSupremeCourtAppealDateInput}
                required
              />
            </Box>
          </Modal>
        )}
      </AnimatePresence>
      {modalVisible === 'REVOKE_SEND_TO_PRISON_ADMIN' && (
        <Modal
          title="Afturkalla úr fullnustu"
          text={`Mál ${workingCase.courtCaseNumber} verður afturkallað.\nÁkærði: ${defendant.name}.`}
          buttons={[
            {
              text: core.cancel,
              onClick: () => setModalVisible(undefined),
              variant: 'ghost',
            },
            {
              text: 'Afturkalla',
              onClick: () => {
                setAndSendDefendantToServer(
                  {
                    caseId: workingCase.id,
                    defendantId: defendant.id,
                    isSentToPrisonAdmin: false,
                  },
                  setWorkingCase,
                )

                setModalVisible(undefined)
              },
              isLoading: isUpdatingDefendant,
            },
          ]}
        />
      )}
      {modalVisible === 'CLOSE_WITHOUT_ENFORCEMENT' && (
        <Modal
          title="Ljúka máli án fullnustu"
          text={`Máli ${workingCase.courtCaseNumber} verður lokið án fullnustu gagnvart ákærða ${defendant.name}.\nAthugið að ekki er hægt að afturkalla þessa aðgerð.`}
          buttons={[
            {
              text: core.cancel,
              onClick: () => setModalVisible(undefined),
              variant: 'ghost',
            },
            {
              text: 'Ljúka máli',
              onClick: async () => {
                const updated = await updateDefendant({
                  caseId: workingCase.id,
                  defendantId: defendant.id,
                  isClosedWithoutEnforcement: true,
                })

                if (!updated) {
                  return
                }

                // The closed date is derived from an event log created on the
                // server, so it only arrives with a case refetch. Set it
                // optimistically for immediate display - the server records
                // the same moment.
                setWorkingCase((prevWorkingCase) => ({
                  ...prevWorkingCase,
                  defendants: prevWorkingCase.defendants?.map((d) =>
                    d.id === defendant.id
                      ? {
                          ...d,
                          isClosedWithoutEnforcement: true,
                          closedWithoutEnforcementDate:
                            new Date().toISOString(),
                        }
                      : d,
                  ),
                }))

                setModalVisible(undefined)
              },
              isLoading: isUpdatingDefendant,
            },
          ]}
        />
      )}
    </>
  )

  return {
    registerInPoliceSystem,
    revokeSendToPrisonAdmin,
    closeWithoutEnforcement,
    acquittal,
    appealPermission,
    supremeCourtAppeal,
    modal,
  }
}

export default useVerdictEnforcementActions
