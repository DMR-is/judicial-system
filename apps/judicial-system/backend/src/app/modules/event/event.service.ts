import fetch from 'isomorphic-fetch'
import partition from 'lodash/partition'

import { Inject, Injectable } from '@nestjs/common'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'

import {
  capitalize,
  formatCaseType,
  formatDate,
  readableIndictmentSubtypes,
} from '@judicial/judicial-system/formatters'
import {
  AppealCaseTransition,
  CaseTransition,
  isIndictmentCase,
} from '@judicial/judicial-system/types'

import { type Case, DateLog } from '../repository'
import { eventModuleConfig } from './event.config'
import { serializeErrorForSlack } from './event.logic'

const errorEmojis = [
  ':sos:',
  ':scream:',
  ':exploding_head:',
  ':cry:',
  ':fearful:',
  ':face_with_raised_eyebrow:',
  ':unamused:',
  ':face_with_monocle:',
  ':skull_and_crossbones:',
  ':see_no_evil:',
  ':hear_no_evil:',
  ':speak_no_evil:',
  ':bomb:',
  ':bangbang:',
  ':x:',
]

type CaseEvent =
  | CaseTransition
  | 'ARCHIVE'
  | 'CREATE'
  | 'CREATE_XRD'
  | 'DUPLICATE'
  | 'EXTEND'
  | 'RESUBMIT'
  | 'SCHEDULE_ARRAIGNMENT_DATE'
  | 'SCHEDULE_COURT_DATE'
  | 'SPLIT'
  | 'SUBPOENA_ISSUED'
  | 'SUBPOENA_DELIVERED_TO_POLICE'
  | 'SUBPOENA_SERVICE_STATUS'
  | 'VERDICT_DELIVERED_TO_POLICE'
  | 'VERDICT_SERVICE_STATUS'

// Confirming a verdict appeal, or taking a confirmation back, is not
// announced: its outcome stays with the court of appeals until it is released.
// Releasing it completes an áfrýjun, not a kæra, so it is announced as an
// event of its own.
type UnannouncedAppealCaseTransition =
  | AppealCaseTransition.MARK_APPEAL_READY_TO_COMPLETE
  | AppealCaseTransition.UNMARK_APPEAL_READY_TO_COMPLETE

// Events of an áfrýjun. The appeal summons and the court of appeals verdict
// are served through the police like a subpoena and a district court verdict
// are, and each has events of its own so that an announcement names the
// document it is about.
const verdictAppealEvents = [
  'APPEAL_SUMMONS_DELIVERED_TO_POLICE',
  'APPEAL_SUMMONS_SERVICE_STATUS',
  'APPEAL_VERDICT_DELIVERED_TO_POLICE',
  'APPEAL_VERDICT_SERVICE_STATUS',
  'COMPLETE_VERDICT_APPEAL',
] as const

type VerdictAppealEvent = typeof verdictAppealEvents[number]

type AppealCaseEvent =
  | Exclude<AppealCaseTransition, UnannouncedAppealCaseTransition>
  | VerdictAppealEvent
  | 'CREATE_APPEAL'

type Event = CaseEvent | AppealCaseEvent

const isVerdictAppealEvent = (event: Event): event is VerdictAppealEvent =>
  verdictAppealEvents.includes(event as VerdictAppealEvent)

const eventHeading: Record<Event, string> = {
  [CaseTransition.ACCEPT]: ':white_check_mark: Samþykkt',
  [CaseTransition.ACCEPT_REVIEW]: ':white_check_mark: Yfirlestur samþykktur',
  APPEAL_SUMMONS_DELIVERED_TO_POLICE:
    ':oncoming_police_car: Áfrýjunarstefna send til RLS',
  APPEAL_SUMMONS_SERVICE_STATUS:
    ':page_with_curl: Birtingarstaða á áfrýjunarstefnu uppfærð',
  APPEAL_VERDICT_DELIVERED_TO_POLICE:
    ':oncoming_police_car: Dómur Landsréttar sendur til RLS',
  APPEAL_VERDICT_SERVICE_STATUS:
    ':mailbox_with_no_mail: Birtingarstaða á dómi Landsréttar uppfærð',
  ARCHIVE: ':file_cabinet: Sett í geymslu',
  [CaseTransition.ASK_FOR_CANCELLATION]: ':interrobang: Beðið um afturköllun',
  [CaseTransition.ASK_FOR_CONFIRMATION]: ':question: Beðið um staðfestingu',
  [CaseTransition.ASK_FOR_REVIEW]: ':mag: Beðið um yfirlestur',
  [CaseTransition.COMPLETE]: ':white_check_mark: Lokið',
  [AppealCaseTransition.COMPLETE_APPEAL]: ':white_check_mark: Kæru lokið',
  COMPLETE_VERDICT_APPEAL: ':white_check_mark: Áfrýjun lokið',
  [CaseTransition.CORRECT]: ':construction: Opnað til leiðréttingar',
  CREATE: ':new: Mál stofnað',
  CREATE_APPEAL: ':judge: Kæra',
  CREATE_XRD: ':new: Mál stofnað í gegnum Strauminn',
  DUPLICATE: ':recycle: Mál afritað í drög',
  [CaseTransition.DELETE]: ':fire: Afturkallað',
  [CaseTransition.DENY_INDICTMENT]: ':no_entry_sign: Ákæru hafnað',
  [CaseTransition.DENY_REVIEW]: ':x: Yfirlestur hafnað',
  [CaseTransition.DISMISS]: ':woman-shrugging: Vísað frá',
  EXTEND: ':recycle: Mál framlengt',
  [CaseTransition.MOVE]: ':flying_disc: Máli úthlutað á nýjan dómstól',
  [CaseTransition.OPEN]: ':unlock: Opnað fyrir dómstól',
  [CaseTransition.RECEIVE]: ':eyes: Móttekið',
  [AppealCaseTransition.RECEIVE_APPEAL]: ':eyes: Kæra móttekin',
  [CaseTransition.REJECT]: ':negative_squared_cross_mark: Hafnað',
  [CaseTransition.REOPEN]: ':recycle: Mál enduropnað',
  [AppealCaseTransition.REOPEN_APPEAL]:
    ':building_construction: Kæra opnuð aftur',
  RESUBMIT: ':mailbox_with_mail: Sent aftur',
  SCHEDULE_ARRAIGNMENT_DATE: ':calendar: Þingfestingartíma úthlutað',
  SCHEDULE_COURT_DATE: ':timer_clock: Fyrirtökutíma úthlutað',
  SPLIT: ':scissors: Mál klofið',
  [CaseTransition.SUBMIT]: ':mailbox_with_mail: Sent',
  SUBPOENA_ISSUED: ':envelope_with_arrow: Fyrirkall gefið út',
  SUBPOENA_DELIVERED_TO_POLICE: ':oncoming_police_car: Fyrirkall sent til RLS',
  SUBPOENA_SERVICE_STATUS: ':page_with_curl: Staða fyrirkalls uppfærð',
  VERDICT_DELIVERED_TO_POLICE: ':oncoming_police_car: Dómur sendur til RLS',
  VERDICT_SERVICE_STATUS:
    ':mailbox_with_no_mail: Birtingarstaða á dómi uppfærð',
  [AppealCaseTransition.WITHDRAW_APPEAL]:
    ':leftwards_arrow_with_hook: Kæra afturkölluð',
}

const caseEventsToLog = [
  'ACCEPT',
  'APPEAL_SUMMONS_DELIVERED_TO_POLICE',
  'APPEAL_SUMMONS_SERVICE_STATUS',
  'APPEAL_VERDICT_DELIVERED_TO_POLICE',
  'APPEAL_VERDICT_SERVICE_STATUS',
  'CREATE',
  'CREATE_XRD',
  'COMPLETE',
  'DISMISS',
  'REJECT',
  'SCHEDULE_ARRAIGNMENT_DATE',
  'SCHEDULE_COURT_DATE',
  'SUBPOENA_ISSUED',
  'SUBPOENA_DELIVERED_TO_POLICE',
  'SUBPOENA_SERVICE_STATUS',
  'VERDICT_DELIVERED_TO_POLICE',
  'VERDICT_SERVICE_STATUS',
]

@Injectable()
export class EventService {
  constructor(
    @Inject(eventModuleConfig.KEY)
    private readonly config: ConfigType<typeof eventModuleConfig>,
    @Inject(LOGGER_PROVIDER)
    private readonly logger: Logger,
  ) {}

  async postEvent(
    event: Event,
    theCase: Case,
    info?: { [key: string]: string | boolean | Date | undefined },
  ) {
    try {
      if (!this.config.url) {
        return
      }

      const title = eventHeading[event]
      const typeText = `${capitalize(formatCaseType(theCase.type))}${
        isIndictmentCase(theCase.type)
          ? `:(${readableIndictmentSubtypes(
              theCase.policeCaseNumbers,
              theCase.indictmentSubtypes,
            ).join(', ')})`
          : ''
      } *${theCase.id}*`
      const policeCaseNumbersText = theCase.policeCaseNumbers?.length
        ? theCase.policeCaseNumbers.join(', ')
        : 'LÖKE númer ekki skráð'
      const prosecutionText = `${
        theCase.prosecutorsOffice ? `${theCase.prosecutorsOffice.name} ` : ''
      }*${policeCaseNumbersText}*`
      const courtText = theCase.court
        ? `\n>${theCase.court.name} ${
            theCase.courtCaseNumber ? `*${theCase.courtCaseNumber}*` : ''
          }`
        : ''
      // A verdict appeal event is about the verdict appeal, never the ruling
      // appeal the case may also have.
      const appealCaseNumber = isVerdictAppealEvent(event)
        ? theCase.verdictAppealCase?.appealCaseNumber
        : theCase.appealCase?.appealCaseNumber
      const courtOfAppealsText = appealCaseNumber
        ? `\n>Landsréttur *${appealCaseNumber}*`
        : ''
      const courtDateText =
        event === 'SCHEDULE_COURT_DATE' || event === 'SCHEDULE_ARRAIGNMENT_DATE'
          ? `\n>Dómari ${
              theCase.judge?.name ?? 'er ekki skráður'
            }\n>Dómritari ${
              theCase.registrar?.name ?? 'er ekki skráður'
            }\n>Fyrirtaka ${
              formatDate(
                DateLog.courtDate(theCase.dateLogs)?.date ??
                  DateLog.arraignmentDate(theCase.dateLogs)?.date,
                'dd.MM.y HH:mm',
              ) ?? 'er ekki skráð'
            }`
          : ''

      const infoText = this.getInfoText(info)

      await fetch(`${this.config.url}`, {
        method: 'POST',
        headers: { 'Content-type': 'application/json' },
        body: JSON.stringify({
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*${title}*\n>${typeText}\n>${prosecutionText}${courtText}${courtOfAppealsText}${courtDateText}\n>${infoText}`,
              },
            },
          ],
        }),
      })
      this.logInfo(event, theCase)
    } catch (error) {
      // Tolerate failure, but log error
      this.logger.error(
        `Failed to post event ${event} for case ${theCase.id}`,
        { error },
      )
    }
  }

  async postDailyLawyerRegistryResetEvent(count: number) {
    const title = ':arrows_counterclockwise: Lögmannaskrá'
    const message = `Lögmannaskrá uppfærð. Alls ${count} lögmenn á skrá.`

    try {
      if (!this.config.url) {
        return
      }

      await fetch(`${this.config.url}`, {
        method: 'POST',
        headers: { 'Content-type': 'application/json' },
        body: JSON.stringify({
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*${title}*\n${message}`,
              },
            },
          ],
        }),
      })
    } catch (error) {
      this.logger.error(`Failed to reset lawyer registry`, {
        error,
      })
    }
  }

  async postDailyVerdictServiceDeliveryEvent(
    delivered: {
      delivered: boolean
      caseId: string
      defendantId: string
      isAppealVerdict: boolean
    }[],
  ) {
    const [success, failure] = partition(
      delivered,
      (result) => result.delivered,
    )
    const title = ':outbox_tray: Birtingarvottorð dóma'
    const hasFailedDeliveries = failure.length > 0

    // A defendant may have both certificates delivered on the same day, so
    // the court of appeals ones are marked to tell the lines apart.
    const formatResult = (result: typeof delivered[number]) =>
      `>Dómfelldi: ${result.defendantId}, Mál: ${result.caseId}${
        result.isAppealVerdict ? ' (Landsréttur)' : ''
      }`

    const successList = success.map(formatResult)
    const successText = `Alls ${
      success.length
    } birtingarvottorð send í LÖKE: \n${successList.join('\n')}`

    const failureList = failure.map(formatResult)
    const failureText = hasFailedDeliveries
      ? `Tókst ekki að senda ${
          failure.length
        } birtingarvottorð í LÖKE: \n${failureList.join('\n')}`
      : ''

    try {
      if (!this.config.url) {
        return
      }

      await fetch(`${this.config.url}`, {
        method: 'POST',
        headers: { 'Content-type': 'application/json' },
        body: JSON.stringify({
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*${title}*\n${successText}\n${failureText}`,
              },
            },
          ],
        }),
      })
    } catch (error) {
      this.logger.error(`Failed to log verdict service delivery event`, {
        error,
      })
    }
  }

  async postDailyHearingArrangementEvents(date: Date, cases: Case[]) {
    const title = `:judge: Fyrirtökur ${formatDate(date)}`

    const arrangementTexts = cases.map((theCase) => {
      return `>${theCase.courtCaseNumber}: ${
        formatDate(
          DateLog.courtDate(theCase.dateLogs)?.date ??
            DateLog.arraignmentDate(theCase.dateLogs)?.date,
          'p',
        ) ?? date
      }`
    })

    const arrangementSummary =
      arrangementTexts.length > 0
        ? arrangementTexts.join('\n')
        : '>Engar fyrirtökur á dagskrá'

    try {
      if (!this.config.url) {
        return
      }

      await fetch(`${this.config.url}`, {
        method: 'POST',
        headers: { 'Content-type': 'application/json' },
        body: JSON.stringify({
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*${title}*\n${arrangementSummary}`,
              },
            },
          ],
        }),
      })
    } catch (error) {
      this.logger.error(`Failed to post court hearing arrangement summary`, {
        error,
      })
    }
  }

  async postErrorEvent(
    message: string,
    info: { [key: string]: string | boolean | Date | undefined },
    reason?: Error,
  ) {
    try {
      if (!this.config.errorUrl) {
        return
      }

      const infoText = this.getInfoText(info)

      await fetch(`${this.config.errorUrl}`, {
        method: 'POST',
        headers: { 'Content-type': 'application/json' },
        body: JSON.stringify({
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `${
                  errorEmojis[Math.floor(Math.random() * errorEmojis.length)]
                } *${message}:*\n${infoText}>${
                  reason ? serializeErrorForSlack(reason) : ''
                }`,
              },
            },
          ],
        }),
      })
    } catch (error) {
      // Tolerate failure, but log error
      this.logger.error(`Failed to post an error event`, { error })
    }
  }

  getInfoText = (info?: {
    [key: string]: string | boolean | Date | undefined
  }) => {
    let infoText = ''

    if (info) {
      let property: keyof typeof info
      for (property in info) {
        infoText = `${infoText}${property}: ${
          info[property] ?? 'Ekki skráð'
        }\n>`
      }
    }

    return infoText
  }

  logInfo = (event: Event, theCase: Case) => {
    if (!caseEventsToLog.includes(event)) {
      return
    }

    let extraInfo

    switch (event) {
      case 'SCHEDULE_ARRAIGNMENT_DATE':
      case 'SCHEDULE_COURT_DATE':
        extraInfo = `courtDate: ${formatDate(
          DateLog.courtDate(theCase.dateLogs)?.date ??
            DateLog.arraignmentDate(theCase.dateLogs)?.date,
          'dd.MM.y HH:mm',
        )}`
        break
      default:
        break
    }

    this.logger.info(`Event ${event} for case ${theCase.id}`, {
      caseId: theCase.id,
      event,
      extraInfo,
    })
  }
}
