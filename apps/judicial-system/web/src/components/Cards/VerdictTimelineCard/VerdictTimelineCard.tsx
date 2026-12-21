import type { FC } from 'react'
import { useContext, useEffect, useMemo, useState } from 'react'
import { useIntl } from 'react-intl'
import { AnimatePresence, motion } from 'motion/react'
import { useRouter } from 'next/router'

import { Box, Button, Text } from '@judicial/island-ui/core'
import {
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_APPEAL_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_SEND_TO_PRISON_ADMIN_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_STATEMENT_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  formatDate,
  getServiceRequirementText,
  getVerdictAppealDecision,
} from '@judicial/judicial-system/formatters'
import {
  Feature,
  findAppealStatementDeadline,
  getIndictmentAppealDeadline,
  isPublicProsecutionOfficeUser,
  isPublicProsecutionUser,
} from '@judicial/judicial-system/types'
import { core, errors } from '@judicial/judicial-system-web/messages'
import BlueBox from '@judicial/judicial-system-web/src/components/BlueBox/BlueBox'
import ContextMenuCard from '@judicial/judicial-system-web/src/components/Cards/ContextMenuCard/ContextMenuCard'
import * as styles from '@judicial/judicial-system-web/src/components/Cards/IconCard/IconCard.css'
import DateTime from '@judicial/judicial-system-web/src/components/DateTime/DateTime'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import IconButton from '@judicial/judicial-system-web/src/components/IconButton/IconButton'
import { getAppealExpirationInfo } from '@judicial/judicial-system-web/src/components/InfoCard/DefendantInfo/DefendantInfo.logic'
import Modal from '@judicial/judicial-system-web/src/components/Modals/Modal/Modal'
import ExpandingSection from '@judicial/judicial-system-web/src/components/Motion/ExpandingSection'
import SectionHeading from '@judicial/judicial-system-web/src/components/SectionHeading/SectionHeading'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import VerdictAppealDecisionChoice from '@judicial/judicial-system-web/src/components/VerdictAppealDecisionChoice/VerdictAppealDecisionChoice'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseTransition,
  CaseIndictmentRulingDecision,
  ServiceRequirement,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  formatDateForServer,
  useAppealCase,
  useAppealCaseModals,
} from '@judicial/judicial-system-web/src/utils/hooks'
import useVerdict from '@judicial/judicial-system-web/src/utils/hooks/useVerdict'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import { toast } from '@judicial/judicial-system-web/src/utils/toast'

import DefendantVerdictCardTitle from './DefendantVerdictCardTitle'
import {
  defendantHasStandingVerdictAppeal,
  getProsecutionVerdictAppealItem,
} from './prosecutionVerdictAppeal.logic'
import {
  canProsecutorFileVerdictStatement,
  getProsecutionStatementStatusItem,
} from './prosecutionVerdictAppealStatement.logic'
import useVerdictEnforcementActions from './useVerdictEnforcementActions'
import { getVerdictAppealWithdrawalRequestItem } from './verdictAppealWithdrawalRequest.logic'
import type { VerdictTimelineItem } from './VerdictTimelineBody'
import VerdictTimelineBody from './VerdictTimelineBody'
import {
  canRegisterVerdictAppeal,
  canSetDefendantVerdictStance,
  canWithdrawVerdictAppeal,
  isAcquittedByPublicProsecutionOffice,
  isAfterVerdictAppealDeadline,
  withAppealDefender,
} from './VerdictTimelineCard.logic'
import { strings } from './VerdictTimelineCard.strings'

interface Props {
  defendant: Defendant
  canDefendantAppealVerdict: boolean
  // 'collapsedReadOnly' shows the district court verdict as history below the
  // Court of Appeals verdict: no menu and nothing to edit, with the bullets
  // behind a toggle that starts closed.
  variant?: 'default' | 'collapsedReadOnly'
}

type VisibleModal =
  | {
      type: 'CONFIRM_APPEAL_AFTER_DEADLINE'
      appealDate: Date
    }
  | {
      type: 'WITHDRAW_VERDICT_APPEAL'
      appealCaseId: string
    }

const VerdictTimelineCard: FC<Props> = (props) => {
  const router = useRouter()
  const { defendant, canDefendantAppealVerdict, variant = 'default' } = props
  const isReadOnly = variant === 'collapsedReadOnly'
  const { verdict } = defendant
  const { formatMessage } = useIntl()
  const { workingCase, setWorkingCase, refreshCase } = useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features } = useContext(FeatureContext)
  const enforcementActions = useVerdictEnforcementActions(defendant)
  const { setAndSendVerdictToServer } = useVerdict()
  const { transitionAppealCase, isTransitioningAppealCase } = useAppealCase()
  const prosecutionStatementRoute = `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_STATEMENT_ROUTE}/${workingCase.id}`
  const {
    appealCaseModals: prosecutionStatementModals,
    openConfirmStatementAfterDeadline,
  } = useAppealCaseModals({ confirmStatementRoute: prosecutionStatementRoute })

  const [modalVisible, setModalVisible] = useState<VisibleModal>()
  const [isExpanded, setIsExpanded] = useState<boolean>(false)
  const [pendingServiceDate, setPendingServiceDate] = useState<Date>()
  const [pendingAppealDate, setPendingAppealDate] = useState<Date>()
  const [isServiceDatePickerClosing, setIsServiceDatePickerClosing] =
    useState<boolean>(false)
  const [isAppealDatePickerClosing, setIsAppealDatePickerClosing] =
    useState<boolean>(false)
  const [dates, setDates] = useState<{
    serviceDate?: Date
    appealDate?: Date
  }>({
    serviceDate: undefined,
    appealDate: undefined,
  })

  const isFine =
    workingCase.indictmentRulingDecision === CaseIndictmentRulingDecision.FINE

  const isAcquitted = isAcquittedByPublicProsecutionOffice(
    workingCase,
    defendant,
  )

  const isServiceRequired =
    verdict?.serviceRequirement === ServiceRequirement.REQUIRED

  const showDatePickers =
    !defendant.isSentToPrisonAdmin &&
    !defendant.isClosedWithoutEnforcement &&
    !isFine

  // With verdict appeals on, an appeal that arrives by letter or email is
  // registered on its own page, from the menu, and becomes an appeal case; the
  // date picker, which only stamped the verdict, goes away. Off, the card is as
  // it was.
  const isVerdictAppealRegistrationEnabled = features.includes(
    Feature.INDICTMENT_APPEAL,
  )

  // The appeal date records when an appeal actually happened, which the public
  // prosecution office may well need to register after the deadline has run out
  // - either late bookkeeping for a timely appeal, or a genuinely late appeal.
  // The latter is confirmed in a modal, see handleSetDate.
  const showAppealDatePicker =
    !isVerdictAppealRegistrationEnabled &&
    canDefendantAppealVerdict &&
    !verdict?.appealDate
  const shouldShowAppealDatePicker =
    showAppealDatePicker && !isAppealDatePickerClosing

  const showServiceDateDatePicker = isServiceRequired && !verdict?.serviceDate
  const shouldShowServiceDatePicker =
    showServiceDateDatePicker && !isServiceDatePickerClosing

  const collapsibleRowVariants = {
    visible: { opacity: 1, height: 'auto' },
    exit: { opacity: 0, height: 0 },
  }

  const appealExpirationInfo = useMemo(() => {
    const { verdictAppealDeadline, isVerdictAppealDeadlineExpired } = defendant
    const appealDeadlineResult = verdictAppealDeadline
      ? {
          deadlineDate: verdictAppealDeadline,
          isDeadlineExpired: !!isVerdictAppealDeadlineExpired,
        }
      : dates.serviceDate
      ? getIndictmentAppealDeadline({
          baseDate: dates.serviceDate,
          isFine: false,
        })
      : undefined

    return getAppealExpirationInfo({
      verdictAppealDeadline: appealDeadlineResult?.deadlineDate,
      isVerdictAppealDeadlineExpired:
        appealDeadlineResult?.isDeadlineExpired ?? false,
    })
  }, [dates.serviceDate, defendant])

  const serviceRequirementText = useMemo(
    () =>
      verdict?.serviceRequirement
        ? getServiceRequirementText(verdict.serviceRequirement)
        : null,
    [verdict?.serviceRequirement],
  )

  // Landsréttur birtingarákvörðun on the same top card once staff have
  // confirmed it. Same audience as the service banners: PPO staff and
  // public-prosecutor office prosecutors. Defenders and Landsréttur also load
  // appealVerdicts, but are not shown this line. Draft radio choices must not
  // show here. Appended, never replaces the district-court verdict line.
  const appealVerdict = defendant.appealVerdicts?.[0]
  const canSeeAppealVerdictServiceDecision =
    isPublicProsecutionOfficeUser(user) || isPublicProsecutionUser(user)
  const appealVerdictServiceRequirementText = useMemo(() => {
    if (!canSeeAppealVerdictServiceDecision) {
      return null
    }

    const requirement = appealVerdict?.serviceRequirement
    if (!appealVerdict?.serviceDecisionConfirmedDate || !requirement) {
      return null
    }

    const text = getServiceRequirementText(requirement)
    return text ? `Dómur Landsréttar: ${text}` : null
  }, [
    appealVerdict?.serviceDecisionConfirmedDate,
    appealVerdict?.serviceRequirement,
    canSeeAppealVerdictServiceDecision,
  ])

  const defendantIsInAppeal =
    defendantHasStandingVerdictAppeal(
      workingCase.verdictAppealCase,
      defendant.id,
    ) || Boolean(defendant.verdict?.appealDate)

  const textItems = useMemo(() => {
    const items: VerdictTimelineItem[] = []

    const pushIf = (condition: boolean, message: string | null) => {
      if (condition && message) {
        items.push({ text: message })
      }
    }

    // The read-only card has no stance choice below the bullets, so the
    // stance is a bullet of its own.
    const stanceText = verdict?.appealDecision
      ? `Afstaða dómfellda: ${getVerdictAppealDecision(verdict.appealDecision)}`
      : null

    pushIf(!!serviceRequirementText, serviceRequirementText)
    // The read-only card sits below the Court of Appeals verdict card, which
    // shows that verdict's service itself.
    pushIf(
      !isReadOnly && !!appealVerdictServiceRequirementText,
      appealVerdictServiceRequirementText,
    )

    if (isFine) {
      items.push({
        text: formatMessage(
          {
            id: strings.fineAppealDeadline,
            defaultMessage: strings.fineAppealDeadline,
          },
          {
            appealDeadlineIsInThePast: defendant.isVerdictAppealDeadlineExpired,
            appealDeadline: formatDate(defendant.verdictAppealDeadline),
          },
        ),
      })
    } else if (verdict?.serviceDate) {
      pushIf(
        !!isServiceRequired,
        formatMessage(
          {
            id: strings.defendantVerdictViewedDate,
            defaultMessage: strings.defendantVerdictViewedDate,
          },
          {
            date: formatDate(verdict?.serviceDate),
          },
        ),
      )

      items.push({
        text: formatMessage(appealExpirationInfo.message, {
          appealExpirationDate: appealExpirationInfo.date,
          deadlineType: verdict?.isDefaultJudgement
            ? 'Endurupptökufrestur'
            : 'Áfrýjunarfrestur',
        }),
      })

      pushIf(isReadOnly, stanceText)

      // Same wording as the defence card (design, 2026-09-10).
      pushIf(
        !!verdict?.appealDate,
        withAppealDefender(
          `Dómfelldi áfrýjaði ${formatDate(verdict?.appealDate)}`,
          defendant.appealDefenderName,
        ),
      )
    } else {
      // A defendant present at the ruling takes a stance without the verdict
      // being served.
      pushIf(isReadOnly, stanceText)
    }

    // A defender who wants the defendant's appeal taken back asks the office,
    // which is the one that withdraws it from this card's menu.
    const withdrawalRequestItem = getVerdictAppealWithdrawalRequestItem(
      workingCase.verdictAppealCase,
      defendant.id,
    )

    if (withdrawalRequestItem) {
      items.push(withdrawalRequestItem)
    }

    // The prosecution's own appeal, which does not depend on the verdict having
    // been served on the defendant, so it sits outside the service branch.
    const prosecutionAppealItem = getProsecutionVerdictAppealItem(
      workingCase.verdictAppealCase,
      defendant.id,
    )

    if (prosecutionAppealItem) {
      items.push(prosecutionAppealItem)
    }

    // The prosecution statement is case-level (no party ids). Only show its
    // deadline, or when it was sent, on cards for defendants who are part of
    // the standing appeal.
    if (defendantIsInAppeal) {
      const statementStatusItem = getProsecutionStatementStatusItem(
        workingCase.verdictAppealCase,
      )

      if (statementStatusItem) {
        items.push(statementStatusItem)
      }
    }

    // The read-only card sits below the Court of Appeals verdict card, which
    // shows what the office has done about enforcement.
    if (
      !isReadOnly &&
      defendant.sentToPrisonAdminDate &&
      defendant.isSentToPrisonAdmin
    ) {
      items.push({
        text: formatMessage(
          {
            id: strings.sendToPrisonAdminDate,
            defaultMessage: strings.sendToPrisonAdminDate,
          },
          {
            date: formatDate(defendant.sentToPrisonAdminDate),
          },
        ),
      })
    }

    if (
      !isReadOnly &&
      defendant.isClosedWithoutEnforcement &&
      defendant.closedWithoutEnforcementDate
    ) {
      items.push({
        text: `Máli lokið án fullnustu ${formatDate(
          defendant.closedWithoutEnforcementDate,
        )}`,
      })
    }

    return items
  }, [
    appealExpirationInfo.date,
    appealExpirationInfo.message,
    defendant,
    formatMessage,
    isFine,
    isReadOnly,
    isServiceRequired,
    appealVerdictServiceRequirementText,
    serviceRequirementText,
    verdict,
    workingCase.verdictAppealCase,
    defendantIsInAppeal,
  ])

  const handleDateChange = (
    date: Date | undefined,
    valid: boolean,
    type: keyof typeof dates,
  ) => {
    if (!date) {
      // Do nothing
      return
    }

    if (!valid) {
      toast.error(errors.invalidDate)
      return
    }

    setDates((prev) => ({ ...prev, [type]: date }))
  }

  const handleSetDate = (type: keyof typeof dates) => {
    const date = dates[type]

    if (!date) {
      toast.error(errors.invalidDate)
      return
    }

    // Service date: hide picker first, then submit on exit complete
    if (type === 'serviceDate') {
      setPendingServiceDate(date)
      setIsServiceDatePickerClosing(true)
      return
    }

    // Appeal date: hide picker first, then submit on exit complete
    if (type === 'appealDate') {
      // Registering an appeal that happened after the deadline ran out is
      // allowed, but confirmed first. Note that the picker only reaches back to
      // today, so this can only ever trigger once the deadline has passed -
      // registering a timely appeal late goes through without a prompt.
      if (isAfterVerdictAppealDeadline(defendant, date)) {
        setModalVisible({
          type: 'CONFIRM_APPEAL_AFTER_DEADLINE',
          appealDate: date,
        })
        return
      }

      submitAppealDate(date)
    }
  }

  const submitAppealDate = (date: Date) => {
    setPendingAppealDate(date)
    setIsAppealDatePickerClosing(true)
  }

  const sendVerdictDate = (type: keyof typeof dates, date: Date) => {
    setAndSendVerdictToServer(
      {
        caseId: workingCase.id,
        defendantId: defendant.id,
        [type]: formatDateForServer(date),
      },
      setWorkingCase,
    )
  }

  useEffect(() => {
    if (isServiceDatePickerClosing && verdict?.serviceDate) {
      setIsServiceDatePickerClosing(false)
      setPendingServiceDate(undefined)
    }
  }, [isServiceDatePickerClosing, verdict?.serviceDate])

  useEffect(() => {
    if (isAppealDatePickerClosing && verdict?.appealDate) {
      setIsAppealDatePickerClosing(false)
      setPendingAppealDate(undefined)
    }
  }, [isAppealDatePickerClosing, verdict?.appealDate])

  // An appeal that exists as an appeal case - filed by the defender in the
  // system, or registered by the office on a letter - is withdrawn on that
  // appeal case, for this defendant, and the verdict's mirror follows. Only an
  // appeal date stamped before appeal cases existed is cleared on the verdict
  // alone.
  const withdrawVerdictAppeal = async (appealCaseId: string) => {
    const withdrawn = await transitionAppealCase(
      workingCase.id,
      appealCaseId,
      AppealCaseTransition.WITHDRAW_APPEAL,
      undefined,
      defendant.id,
    )

    if (!withdrawn) {
      return
    }

    setModalVisible(undefined)
    refreshCase()
  }

  if (isReadOnly) {
    const toggleLabel = `${isExpanded ? 'Fela' : 'Sýna'} dóm héraðsdóms fyrir ${
      defendant.name ?? 'dómfellda'
    }`

    return (
      <BlueBox>
        <Box
          display="flex"
          justifyContent="spaceBetween"
          alignItems="center"
          marginBottom={2}
        >
          <SectionHeading
            title={defendant.name || ''}
            heading="h4"
            marginBottom={0}
          />
          <IconButton
            icon={isExpanded ? 'remove' : 'add'}
            colorScheme="transparent"
            ariaLabel={toggleLabel}
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((previous) => !previous)}
          />
        </Box>
        <VerdictTimelineBody eyebrow="Dómur héraðsdóms" items={[]} />
        {/* The history fades in as the card grows. Its bullets are mounted
            with the block, so they do not slide in one by one as bullets
            added to an open card do. */}
        <ExpandingSection show={isExpanded}>
          <Box paddingTop={2}>
            <VerdictTimelineBody items={textItems} />
          </Box>
        </ExpandingSection>
      </BlueBox>
    )
  }

  return (
    <>
      <ContextMenuCard
        title={<DefendantVerdictCardTitle defendant={defendant} />}
        menuLabel={`Valmynd fyrir ${defendant.name}`}
        contextMenuItems={[
          ...(defendantIsInAppeal &&
          canProsecutorFileVerdictStatement(workingCase, user)
            ? [
                {
                  title: 'Senda greinargerð',
                  onClick: () => {
                    const statementDeadline = findAppealStatementDeadline(
                      workingCase.verdictAppealCase?.statementDeadlines,
                      {},
                    )

                    if (statementDeadline?.isExpired) {
                      openConfirmStatementAfterDeadline()
                      return
                    }

                    router.push(prosecutionStatementRoute)
                  },
                },
              ]
            : []),
          enforcementActions.registerInPoliceSystem,
          ...(canWithdrawVerdictAppeal(
            workingCase,
            defendant,
            user,
            isVerdictAppealRegistrationEnabled,
          )
            ? [
                {
                  title: 'Afturkalla áfrýjun',
                  onClick: () => {
                    const appealCaseId = workingCase.verdictAppealCase?.id

                    if (appealCaseId) {
                      setModalVisible({
                        type: 'WITHDRAW_VERDICT_APPEAL',
                        appealCaseId,
                      })
                      return
                    }

                    setAndSendVerdictToServer(
                      {
                        caseId: workingCase.id,
                        defendantId: defendant.id,
                        appealDate: null,
                      },
                      setWorkingCase,
                    )
                  },
                },
              ]
            : []),
          ...(!isAcquitted &&
          !verdict?.defendantHasRequestedAppeal &&
          !defendant.isSentToPrisonAdmin &&
          !defendant.isClosedWithoutEnforcement &&
          (defendant.indictmentReviewDecision ||
            (!isFine && verdict?.serviceDate && isServiceRequired))
            ? [
                {
                  title: 'Senda til fullnustu',

                  onClick: () => {
                    router.push(
                      `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_SEND_TO_PRISON_ADMIN_ROUTE}/${workingCase.id}/${defendant.id}`,
                    )
                  },
                },
              ]
            : []),
          ...(enforcementActions.revokeSendToPrisonAdmin
            ? [enforcementActions.revokeSendToPrisonAdmin]
            : []),
          ...(enforcementActions.closeWithoutEnforcement
            ? [enforcementActions.closeWithoutEnforcement]
            : []),
          ...(enforcementActions.acquittal
            ? [enforcementActions.acquittal]
            : []),
          ...(enforcementActions.appealPermission
            ? [enforcementActions.appealPermission]
            : []),
          ...(isVerdictAppealRegistrationEnabled &&
          canRegisterVerdictAppeal(workingCase, defendant, user)
            ? [
                {
                  title: 'Skrá áfrýjun dómfellda',
                  onClick: () => {
                    router.push(
                      `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_CASE_APPEAL_ROUTE}/${workingCase.id}/${defendant.id}`,
                    )
                  },
                },
              ]
            : []),
        ]}
      >
        <VerdictTimelineBody
          eyebrow={isFine ? 'Viðurlagaákvörðun' : 'Dómur'}
          items={textItems}
        >
          {showDatePickers && (
            <AnimatePresence
              onExitComplete={() => {
                if (isServiceDatePickerClosing && pendingServiceDate) {
                  sendVerdictDate('serviceDate', pendingServiceDate)
                  setPendingServiceDate(undefined)
                }

                if (isAppealDatePickerClosing && pendingAppealDate) {
                  sendVerdictDate('appealDate', pendingAppealDate)
                  setPendingAppealDate(undefined)
                }
              }}
            >
              {shouldShowAppealDatePicker && (
                <motion.div
                  key="defendantAppealDate"
                  variants={{
                    visible: {
                      ...collapsibleRowVariants.visible,
                      transition: { opacity: { delay: 0.3 } },
                    },
                    exit: collapsibleRowVariants.exit,
                  }}
                  initial="exit"
                  animate="visible"
                  exit="exit"
                >
                  <Box className={styles.dataContainer}>
                    <DateTime
                      name="defendantAppealDate"
                      datepickerLabel={strings.defendantAppealDateLabel}
                      datepickerPlaceholder={
                        strings.defendantAppealDatePlaceholder
                      }
                      size="sm"
                      onChange={(date, valid) =>
                        handleDateChange(date, valid, 'appealDate')
                      }
                      maxDate={new Date()}
                      blueBox={false}
                      dateOnly
                    />
                    <Button
                      onClick={() => handleSetDate('appealDate')}
                      disabled={!dates.appealDate}
                    >
                      {strings.defendantAppealDateButtonText}
                    </Button>
                  </Box>
                </motion.div>
              )}
              {shouldShowServiceDatePicker && (
                <motion.div
                  key="defendantServiceDate"
                  variants={{
                    visible: collapsibleRowVariants.visible,
                    exit: {
                      ...collapsibleRowVariants.exit,
                      transition: { height: { delay: 0.2 } },
                    },
                  }}
                  initial={false}
                  animate="visible"
                  exit="exit"
                >
                  <Box className={styles.dataContainer}>
                    <DateTime
                      name="defendantServiceDate"
                      datepickerLabel={strings.defendantVerdictServiceDateLabel}
                      datepickerPlaceholder={
                        strings.defendantVerdictServiceDatePlaceholder
                      }
                      size="sm"
                      selectedDate={dates.serviceDate}
                      onChange={(date, valid) =>
                        handleDateChange(date, valid, 'serviceDate')
                      }
                      blueBox={false}
                      maxDate={new Date()}
                      dateOnly
                    />
                    <Button
                      dataTestId="button-defendant-service-date"
                      onClick={() => handleSetDate('serviceDate')}
                      disabled={!dates.serviceDate}
                    >
                      {strings.defendantVerdictServiceDateButtonText}
                    </Button>
                  </Box>
                </motion.div>
              )}
            </AnimatePresence>
          )}
          {canDefendantAppealVerdict && verdict && (
            <motion.div
              key="defendantVerdictAppealDecisionChoice"
              variants={collapsibleRowVariants}
              initial={false}
              animate="visible"
              transition={{ duration: 0.2, ease: 'easeInOut', delay: 0.4 }}
              className={stack({ gap: 2, marginTop: 1 })}
            >
              <Text variant="eyebrow">Afstaða dómfellda til dóms</Text>
              <VerdictAppealDecisionChoice
                defendant={defendant}
                verdict={verdict}
                disabled={
                  !!defendant.isSentToPrisonAdmin ||
                  !!defendant.isClosedWithoutEnforcement ||
                  !canSetDefendantVerdictStance(user)
                }
              />
            </motion.div>
          )}
        </VerdictTimelineBody>
      </ContextMenuCard>
      {enforcementActions.modal}
      {prosecutionStatementModals}
      {modalVisible?.type === 'WITHDRAW_VERDICT_APPEAL' && (
        <Modal
          title="Afturkalla áfrýjun"
          text={`Áfrýjun dóms fyrir ${
            defendant.name ?? 'dómfellda'
          } verður afturkölluð.`}
          buttons={[
            {
              text: core.cancel,
              onClick: () => setModalVisible(undefined),
              variant: 'ghost',
            },
            {
              text: 'Afturkalla',
              onClick: () => withdrawVerdictAppeal(modalVisible.appealCaseId),
              colorScheme: 'destructive',
              isLoading: isTransitioningAppealCase,
            },
          ]}
        />
      )}
      {modalVisible?.type === 'CONFIRM_APPEAL_AFTER_DEADLINE' && (
        <Modal
          title="Áfrýjun eftir að fresti lauk"
          text={`Áfrýjunarfrestur rann út ${formatDate(
            defendant.verdictAppealDeadline,
          )} en skráð áfrýjun er ${formatDate(
            modalVisible.appealDate,
          )}.\nViltu skrá áfrýjunina?`}
          buttons={[
            {
              text: core.cancel,
              onClick: () => setModalVisible(undefined),
              variant: 'ghost',
            },
            {
              text: 'Skrá áfrýjun',
              onClick: () => {
                submitAppealDate(modalVisible.appealDate)
                setModalVisible(undefined)
              },
            },
          ]}
        />
      )}
    </>
  )
}

export default VerdictTimelineCard
