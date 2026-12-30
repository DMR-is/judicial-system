import type { FC } from 'react'
import { Fragment, useContext, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { useRouter } from 'next/router'

import { Box, Button, Checkbox, Text } from '@judicial/island-ui/core'
import {
  DISTRICT_COURT_INDICTMENT_APPEAL_FILES_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_APPEAL_FILES_ROUTE,
  PUBLIC_PROSECUTOR_STAFF_INDICTMENT_APPEAL_SUMMONS_ROUTE,
} from '@judicial/judicial-system/consts'
import { formatDate } from '@judicial/judicial-system/formatters'
import {
  canSendDistrictCourtVerdictAppealCaseFiles,
  Feature,
} from '@judicial/judicial-system/types'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import FileNotFoundModal from '@judicial/judicial-system-web/src/components/Modals/FileNotFoundModal/FileNotFoundModal'
import { Modal } from '@judicial/judicial-system-web/src/components/Modals/Modal/Modal'
import PdfButton from '@judicial/judicial-system-web/src/components/PdfButton/PdfButton'
import SectionHeading from '@judicial/judicial-system-web/src/components/SectionHeading/SectionHeading'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import { api } from '@judicial/judicial-system-web/src/services'
import {
  useAppealSummons,
  useFileList,
} from '@judicial/judicial-system-web/src/utils/hooks'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'

import AppealProcessFileRow from './AppealProcessFileRow'
import {
  canConfirmAppealSummonsRow,
  canShowAddVerdictAppealFiles,
  canShowIssueAppealSummons,
  formatAppealProcessDateTime,
  formatAppealSummonsFileName,
  formatAppealSummonsSentToCourtOfAppealsTooltip,
  getAppealAppointmentLetters,
  getAppealSummonsConfirmedBy,
  getAppealSummonsMenuItems,
  getAppealSummonsRows,
  getAppealSummonsServiceCertificateRows,
  getAppealSummonsServiceRecipientOptions,
  getDistrictCourtVerdictAppealCaseFiles,
  getProsecutionVerdictAppealCaseFiles,
  getVerdictAppealFileGroupKey,
  getVerdictAppealFileGroups,
  getVerdictAppealFileGroupTitle,
  getVerdictAppealFileSentInBy,
  showsAppealSummonses,
} from './VerdictAppealFiles.logic'

/**
 * The appeal-process section of a completed indictment: the áfrýjunarstefna
 * the public prosecution office issues, each defendant's áfrýjunaryfirlýsing,
 * greinargerðir once filed, the files the office sends in the appeal, and the
 * files the district court sends the office when asked for them. Renders
 * nothing until there is something to show. Which files that is, and for whom,
 * is decided by getVerdictAppealFileGroups,
 * getProsecutionVerdictAppealCaseFiles and
 * getDistrictCourtVerdictAppealCaseFiles.
 *
 * The rows offer no deletion: a declaration is the appeal itself, and the way
 * to take it back is to withdraw the appeal from the verdict timeline card.
 */
const VerdictAppealFiles: FC = () => {
  const { workingCase, setWorkingCase } = useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features } = useContext(FeatureContext)
  const router = useRouter()
  const {
    deleteAppealSummons,
    isDeletingAppealSummons,
    confirmAppealSummons,
    isConfirmingAppealSummons,
    sendAppealSummonsToCourtOfAppeals,
    isSendingAppealSummonsToCourtOfAppeals,
    sendAppealSummonsToService,
    isSendingAppealSummonsToService,
  } = useAppealSummons()
  const { onOpen, fileNotFound, dismissFileNotFound } = useFileList({
    caseId: workingCase.id,
  })
  const [summonsIdToDelete, setSummonsIdToDelete] = useState<string>()
  const [summonsIdToConfirm, setSummonsIdToConfirm] = useState<string>()
  const [summonsIdToSend, setSummonsIdToSend] = useState<string>()
  const [summonsIdToSendToService, setSummonsIdToSendToService] =
    useState<string>()
  const [selectedServiceRecipientKeys, setSelectedServiceRecipientKeys] =
    useState<string[]>([])

  const groups = getVerdictAppealFileGroups(workingCase, user)
  const isIndictmentAppealEnabled = features.includes(Feature.INDICTMENT_APPEAL)
  const showSummonses =
    isIndictmentAppealEnabled && showsAppealSummonses(workingCase, user)
  const showIssueButton =
    isIndictmentAppealEnabled && canShowIssueAppealSummons(workingCase, user)
  const summonses = getAppealSummonsRows(workingCase, user)
  const appointmentLetters = getAppealAppointmentLetters(workingCase, user)
  const prosecutionCaseFiles = getProsecutionVerdictAppealCaseFiles(
    workingCase,
    user,
  )
  const showAddFilesButton = canShowAddVerdictAppealFiles(
    workingCase,
    user,
    features,
  )
  const districtCourtCaseFiles = getDistrictCourtVerdictAppealCaseFiles(
    workingCase,
    user,
  )
  // A user is never both public prosecution office staff and district court,
  // so at most one of the two add buttons shows.
  const showAddDistrictCourtFilesButton =
    isIndictmentAppealEnabled &&
    canSendDistrictCourtVerdictAppealCaseFiles(
      user,
      workingCase.verdictAppealCase,
    )

  if (
    groups.length === 0 &&
    prosecutionCaseFiles.length === 0 &&
    districtCourtCaseFiles.length === 0 &&
    !showSummonses &&
    appointmentLetters.length === 0 &&
    !showAddFilesButton &&
    !showAddDistrictCourtFilesButton
  ) {
    return null
  }

  const openAppealSummonsPdf = (appealSummonsId: string) => {
    window.open(
      `${api.apiUrl}/api/case/${workingCase.id}/appealSummons/${appealSummonsId}`,
      '_blank',
    )
  }

  const openAppealSummonsServiceCertificatePdf = (
    appealSummonsId: string,
    serviceId: string,
  ) => {
    window.open(
      `${api.apiUrl}/api/case/${workingCase.id}/appealSummonsServiceCertificate/${appealSummonsId}/${serviceId}`,
      '_blank',
    )
  }

  const handleConfirmDeleteAppealSummons = async () => {
    if (!summonsIdToDelete) {
      return
    }

    const deleted = await deleteAppealSummons(workingCase.id, summonsIdToDelete)

    if (!deleted) {
      return
    }

    setWorkingCase((prev) => ({
      ...prev,
      verdictAppealCase: prev.verdictAppealCase
        ? {
            ...prev.verdictAppealCase,
            appealSummonses: prev.verdictAppealCase.appealSummonses?.filter(
              (summons) => summons.id !== summonsIdToDelete,
            ),
          }
        : prev.verdictAppealCase,
    }))
    setSummonsIdToDelete(undefined)
  }

  const handleConfirmAppealSummons = async () => {
    if (!summonsIdToConfirm) {
      return
    }

    const confirmed = await confirmAppealSummons(
      workingCase.id,
      summonsIdToConfirm,
    )

    if (!confirmed) {
      return
    }

    setWorkingCase((prev) => ({
      ...prev,
      verdictAppealCase: prev.verdictAppealCase
        ? {
            ...prev.verdictAppealCase,
            appealSummonses: prev.verdictAppealCase.appealSummonses?.map(
              (summons) =>
                summons.id === confirmed.id
                  ? {
                      ...summons,
                      confirmedDate: confirmed.confirmedDate,
                      confirmedBy: confirmed.confirmedBy,
                    }
                  : summons,
            ),
          }
        : prev.verdictAppealCase,
    }))
    setSummonsIdToConfirm(undefined)
  }

  const handleSendAppealSummonsToCourtOfAppeals = async () => {
    if (!summonsIdToSend) {
      return
    }

    const sent = await sendAppealSummonsToCourtOfAppeals(
      workingCase.id,
      summonsIdToSend,
    )

    if (!sent) {
      return
    }

    setWorkingCase((prev) => ({
      ...prev,
      verdictAppealCase: prev.verdictAppealCase
        ? {
            ...prev.verdictAppealCase,
            appealSummonses: prev.verdictAppealCase.appealSummonses?.map(
              (summons) =>
                summons.id === sent.id
                  ? {
                      ...summons,
                      sentToCourtOfAppealsDate: sent.sentToCourtOfAppealsDate,
                    }
                  : summons,
            ),
          }
        : prev.verdictAppealCase,
    }))
    setSummonsIdToSend(undefined)
  }

  const summonsToSendToService = summonses.find(
    (summons) => summons.id === summonsIdToSendToService,
  )
  const serviceRecipientOptions = summonsToSendToService
    ? getAppealSummonsServiceRecipientOptions(
        summonsToSendToService,
        workingCase.defendants,
        workingCase.civilClaimants,
      )
    : []

  const openSendToServiceModal = (summonsId: string) => {
    const summons = summonses.find((item) => item.id === summonsId)

    if (!summons) {
      return
    }

    const options = getAppealSummonsServiceRecipientOptions(
      summons,
      workingCase.defendants,
      workingCase.civilClaimants,
    )

    setSelectedServiceRecipientKeys(
      options
        .filter((option) => !option.alreadySent && !option.missingNationalId)
        .map((option) => option.key),
    )
    setSummonsIdToSendToService(summonsId)
  }

  const handleSendAppealSummonsToService = async () => {
    if (!summonsIdToSendToService) {
      return
    }

    const recipients = serviceRecipientOptions
      .filter(
        (option) =>
          !option.alreadySent &&
          !option.missingNationalId &&
          selectedServiceRecipientKeys.includes(option.key),
      )
      .map((option) => ({
        defendantId: option.defendantId,
        civilClaimantId: option.civilClaimantId,
      }))

    if (recipients.length === 0) {
      return
    }

    const sent = await sendAppealSummonsToService(
      workingCase.id,
      summonsIdToSendToService,
      recipients,
    )

    if (!sent) {
      return
    }

    setWorkingCase((prev) => ({
      ...prev,
      verdictAppealCase: prev.verdictAppealCase
        ? {
            ...prev.verdictAppealCase,
            appealSummonses: prev.verdictAppealCase.appealSummonses?.map(
              (summons) =>
                summons.id === sent.id
                  ? { ...summons, services: sent.services }
                  : summons,
            ),
          }
        : prev.verdictAppealCase,
    }))
    setSummonsIdToSendToService(undefined)
    setSelectedServiceRecipientKeys([])
  }

  return (
    <Box component="section" dataTestId="verdictAppealFiles">
      <SectionHeading title="Áfrýjunarferli" marginBottom={2} />
      <div className={stack({ gap: 3 })}>
        <div>
          {showSummonses && (
            <Box dataTestId="appealSummonses">
              <Box
                display="flex"
                justifyContent="spaceBetween"
                alignItems="center"
                paddingX={2}
                paddingBottom={2}
                borderBottomWidth="standard"
                borderColor="blue200"
              >
                <Text variant="small">
                  {summonses.length === 0
                    ? 'Áfrýjunarstefna hefur ekki verið gefin út'
                    : 'Áfrýjunarstefna'}
                </Text>
                {showIssueButton && (
                  <Button
                    variant="text"
                    size="small"
                    onClick={() =>
                      router.push(
                        `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_APPEAL_SUMMONS_ROUTE}/${workingCase.id}`,
                      )
                    }
                  >
                    Gefa út áfrýjunarstefnu
                  </Button>
                )}
              </Box>
              {summonses.map((summons) => {
                const fileName = formatAppealSummonsFileName(summons)
                const confirmedLabel = formatAppealProcessDateTime(
                  summons.confirmedDate,
                )
                const sentTooltip =
                  formatAppealSummonsSentToCourtOfAppealsTooltip(
                    summons.sentToCourtOfAppealsDate,
                  )
                const showConfirm = canConfirmAppealSummonsRow(summons, user)

                const summonsRow = (
                  <AppealProcessFileRow
                    title={fileName}
                    titleTooltip={sentTooltip}
                    onOpen={() => openAppealSummonsPdf(summons.id)}
                    menuAriaLabel={`Valmynd fyrir ${fileName}`}
                    meta={
                      confirmedLabel ? (
                        <>
                          <Text whiteSpace="nowrap">{confirmedLabel}</Text>
                          <Text whiteSpace="nowrap" variant="small">
                            {getAppealSummonsConfirmedBy(summons)}
                          </Text>
                        </>
                      ) : undefined
                    }
                    action={
                      showConfirm ? (
                        <Button
                          size="small"
                          onClick={(event) => {
                            event.stopPropagation()
                            if (summonsIdToConfirm) {
                              return
                            }

                            setSummonsIdToConfirm(summons.id)
                          }}
                        >
                          Staðfesta
                        </Button>
                      ) : undefined
                    }
                    menuItems={getAppealSummonsMenuItems(
                      summons,
                      user,
                      () =>
                        router.push(
                          `${PUBLIC_PROSECUTOR_STAFF_INDICTMENT_APPEAL_SUMMONS_ROUTE}/${workingCase.id}/${summons.id}`,
                        ),
                      () => openAppealSummonsPdf(summons.id),
                      () => {
                        if (summonsIdToDelete) {
                          return
                        }

                        setSummonsIdToDelete(summons.id)
                      },
                      () => {
                        if (summonsIdToSendToService) {
                          return
                        }

                        openSendToServiceModal(summons.id)
                      },
                      () => {
                        if (summonsIdToSend) {
                          return
                        }

                        setSummonsIdToSend(summons.id)
                      },
                    )}
                  />
                )

                return (
                  <Fragment key={summons.id}>
                    {summonsRow}
                    {getAppealSummonsServiceCertificateRows(
                      workingCase,
                      summons,
                      user,
                    ).map((certificate) => (
                      <AppealProcessFileRow
                        key={certificate.serviceId}
                        title={certificate.title}
                        onOpen={() =>
                          openAppealSummonsServiceCertificatePdf(
                            summons.id,
                            certificate.serviceId,
                          )
                        }
                        menuAriaLabel={`Valmynd fyrir ${certificate.title}`}
                        menuItems={[
                          {
                            title: 'Opna',
                            onClick: () =>
                              openAppealSummonsServiceCertificatePdf(
                                summons.id,
                                certificate.serviceId,
                              ),
                            icon: 'open',
                          },
                        ]}
                        meta={
                          <Text whiteSpace="nowrap">
                            {certificate.servedAt}
                          </Text>
                        }
                      />
                    ))}
                  </Fragment>
                )
              })}
            </Box>
          )}
          {groups.map((group, index) => (
            <Box key={getVerdictAppealFileGroupKey(group)}>
              {groups.length > 1 && (
                <Box
                  paddingX={2}
                  marginTop={index > 0 || showSummonses ? 2 : 0}
                  marginBottom={1}
                >
                  <Text variant="eyebrow">
                    {getVerdictAppealFileGroupTitle(group)}
                  </Text>
                </Box>
              )}
              {group.files.map((file) => (
                <AppealProcessFileRow
                  key={file.id}
                  title={file.name ?? ''}
                  disabled={!file.isKeyAccessible}
                  onOpen={() => onOpen(file.id)}
                  menuAriaLabel={`Valmynd fyrir ${file.name}`}
                  menuItems={[
                    {
                      title: 'Opna',
                      onClick: () => onOpen(file.id),
                      icon: 'open',
                    },
                  ]}
                  meta={
                    <>
                      {/* Date only, no time of day. An appeal the public
                    prosecution office registers on a letter has only the date
                    the letter was filed, so showing the upload time for appeals
                    filed in the portal would make the two look inconsistent
                    when they are not (design, 2026-09-16). */}
                      <Text whiteSpace="nowrap">
                        {formatDate(file.created, 'dd.MM.y')}
                      </Text>
                      <Text whiteSpace="nowrap" variant="small">
                        {getVerdictAppealFileSentInBy(group, file)}
                      </Text>
                    </>
                  }
                />
              ))}
            </Box>
          ))}
          {[
            {
              files: prosecutionCaseFiles,
              testId: 'verdictAppealProsecutionCaseFiles',
              sentInBy: 'Ákæruvald sendi inn',
            },
            {
              files: districtCourtCaseFiles,
              testId: 'verdictAppealDistrictCourtCaseFiles',
              sentInBy: 'Héraðsdómur sendi inn',
            },
          ]
            .filter(({ files }) => files.length > 0)
            .map(({ files, testId, sentInBy }) => (
              <Box key={testId} dataTestId={testId}>
                {files.map((file) => (
                  <AppealProcessFileRow
                    key={file.id}
                    title={file.name ?? ''}
                    disabled={!file.isKeyAccessible}
                    onOpen={() => onOpen(file.id)}
                    menuAriaLabel={`Valmynd fyrir ${file.name}`}
                    menuItems={[
                      {
                        title: 'Opna',
                        onClick: () => onOpen(file.id),
                        icon: 'open',
                      },
                    ]}
                    meta={
                      <>
                        {/* With the time of day, unlike the party rows: these
                      files are only ever uploaded in the portal, so their
                      upload time is the time they were sent in. */}
                        <Text whiteSpace="nowrap">
                          {formatAppealProcessDateTime(file.created)}
                        </Text>
                        <Text whiteSpace="nowrap" variant="small">
                          {sentInBy}
                        </Text>
                      </>
                    }
                  />
                ))}
              </Box>
            ))}
          {/* Last, because the court writes the letter once the appeal has
          reached it and it has settled who represents each party. Generated on
          demand rather than stored, so there is nothing to date it by here -
          the letter carries the date it was signed. */}
          {appointmentLetters.length > 0 && (
            <div>
              {appointmentLetters.map((letter) => (
                <PdfButton
                  key={letter.key}
                  renderAs="row"
                  caseId={workingCase.id}
                  title={letter.fileName}
                  pdfType="appealAppointmentLetter"
                  elementId={letter.elementId}
                />
              ))}
            </div>
          )}
        </div>
        {[
          {
            show: showAddFilesButton,
            route: PUBLIC_PROSECUTOR_STAFF_INDICTMENT_APPEAL_FILES_ROUTE,
          },
          {
            show: showAddDistrictCourtFilesButton,
            route: DISTRICT_COURT_INDICTMENT_APPEAL_FILES_ROUTE,
          },
        ]
          .filter(({ show }) => show)
          .map(({ route }) => (
            <Box key={route} display="flex" justifyContent="flexEnd">
              <Button
                size="small"
                icon="add"
                onClick={() => router.push(`${route}/${workingCase.id}`)}
              >
                Bæta við gögnum
              </Button>
            </Box>
          ))}
      </div>
      <AnimatePresence>
        {fileNotFound && <FileNotFoundModal dismiss={dismissFileNotFound} />}
      </AnimatePresence>
      {summonsIdToDelete && (
        <Modal
          title="Eyða áfrýjunarstefnu"
          text="Ertu viss um að þú viljir eyða þessari áfrýjunarstefnu?"
          onClose={() => setSummonsIdToDelete(undefined)}
          loading={isDeletingAppealSummons}
          buttons={[
            {
              text: 'Hætta við',
              onClick: () => setSummonsIdToDelete(undefined),
              variant: 'ghost',
            },
            {
              text: 'Eyða',
              onClick: () => handleConfirmDeleteAppealSummons(),
              colorScheme: 'destructive',
              isLoading: isDeletingAppealSummons,
            },
          ]}
        />
      )}
      {summonsIdToConfirm && (
        <Modal
          title="Viltu staðfesta áfrýjunarstefnu?"
          text="Áfrýjunarstefnan verður staðfest rafrænt í þínu nafni. Ef henni er breytt síðar þarf að staðfesta hana aftur."
          onClose={() => setSummonsIdToConfirm(undefined)}
          loading={isConfirmingAppealSummons}
          buttons={[
            {
              text: 'Hætta við',
              onClick: () => setSummonsIdToConfirm(undefined),
              variant: 'ghost',
            },
            {
              text: 'Staðfesta',
              onClick: () => handleConfirmAppealSummons(),
              isLoading: isConfirmingAppealSummons,
            },
          ]}
        />
      )}

      {summonsIdToSend && (
        <Modal
          title="Viltu senda áfrýjunarstefnu til Landsréttar?"
          text="Áfrýjunarstefnan verður aðgengileg Landsrétti í Réttarvörslugátt. Ekki er hægt að breyta henni eftir að hún hefur verið send."
          onClose={() => setSummonsIdToSend(undefined)}
          loading={isSendingAppealSummonsToCourtOfAppeals}
          buttons={[
            {
              text: 'Hætta við',
              onClick: () => setSummonsIdToSend(undefined),
              variant: 'ghost',
            },
            {
              text: 'Senda til Landsréttar',
              onClick: () => handleSendAppealSummonsToCourtOfAppeals(),
              isLoading: isSendingAppealSummonsToCourtOfAppeals,
            },
          ]}
        />
      )}
      {summonsIdToSendToService && (
        <Modal
          title="Viltu senda áfrýjunarstefnu í birtingu?"
          text="Hverjum þarf að birta áfrýjunarstefnuna?"
          onClose={() => {
            setSummonsIdToSendToService(undefined)
            setSelectedServiceRecipientKeys([])
          }}
          loading={isSendingAppealSummonsToService}
          buttons={[
            {
              text: 'Hætta við',
              onClick: () => {
                setSummonsIdToSendToService(undefined)
                setSelectedServiceRecipientKeys([])
              },
              variant: 'ghost',
            },
            {
              text: 'Senda í birtingu',
              onClick: () => handleSendAppealSummonsToService(),
              isLoading: isSendingAppealSummonsToService,
              isDisabled:
                selectedServiceRecipientKeys.filter((key) =>
                  serviceRecipientOptions.some(
                    (option) =>
                      option.key === key &&
                      !option.alreadySent &&
                      !option.missingNationalId,
                  ),
                ).length === 0,
            },
          ]}
        >
          <Box marginTop={2}>
            {serviceRecipientOptions.map((option) => (
              <Box key={option.key} marginBottom={1}>
                <Checkbox
                  id={option.key}
                  name={option.key}
                  label={option.label}
                  checked={
                    option.alreadySent ||
                    selectedServiceRecipientKeys.includes(option.key)
                  }
                  disabled={
                    option.alreadySent ||
                    option.missingNationalId ||
                    isSendingAppealSummonsToService
                  }
                  onChange={(event) => {
                    const { checked } = event.target

                    setSelectedServiceRecipientKeys((prev) =>
                      checked
                        ? [...prev, option.key]
                        : prev.filter((key) => key !== option.key),
                    )
                  }}
                />
              </Box>
            ))}
          </Box>
        </Modal>
      )}
    </Box>
  )
}

export default VerdictAppealFiles
