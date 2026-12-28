import {
  Column,
  CreatedAt,
  DataType,
  ForeignKey,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import { DefendantEventType } from '@judicial/judicial-system/types'

import { Case } from './case.model'
import { Defendant } from './defendant.model'
import { Verdict } from './verdict.model'

@Table({
  tableName: 'defendant_event_log',
  timestamps: true,
})
export class DefendantEventLog extends Model {
  static getEventLogByEventType(
    eventType: DefendantEventType | DefendantEventType[],
    eventLogs: DefendantEventLog[] | undefined,
  ): DefendantEventLog | undefined {
    if (!eventLogs) {
      return undefined
    }

    const eventTypes = Array.isArray(eventType) ? eventType : [eventType]
    const relevantLogs = eventLogs
      .filter((eventLog) => eventTypes.includes(eventLog.eventType))
      // Don't assume any ordering
      .sort((a, b) => b.created.getTime() - a.created.getTime())

    if (relevantLogs.length === 0) {
      return undefined
    }

    return relevantLogs[0]
  }

  static getEventLogDateByEventType(
    eventType: DefendantEventType | DefendantEventType[],
    eventLogs: DefendantEventLog[] | undefined,
  ): Date | undefined {
    return DefendantEventLog.getEventLogByEventType(eventType, eventLogs)
      ?.created
  }

  // When the prison admin received what the defendant is now sent on. A
  // defendant withdrawn and sent again - on the court of appeals verdict in
  // place of the district court verdict - starts afresh, so an opening that
  // predates the latest send no longer counts.
  //
  // An opening with no send on record does count, which is where this parts
  // from hasValidOpenByPrisonAdminEvent below: that one decides whether an
  // opening has to be logged, and logging one too many costs nothing, while
  // this one is shown to the prison admin.
  static getDateOpenedByPrisonAdmin(
    eventLogs: DefendantEventLog[] | undefined,
  ): Date | undefined {
    const dateOpened = DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.OPENED_BY_PRISON_ADMIN,
      eventLogs,
    )
    const dateSent = DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.SENT_TO_PRISON_ADMIN,
      eventLogs,
    )

    return dateOpened && dateSent && dateSent > dateOpened
      ? undefined
      : dateOpened
  }

  // When the given defender first opened the case on the defendant's behalf.
  // An opening by another defender, such as one since replaced, does not count.
  static getDateOpenedByDefender(
    defenderNationalId: string | undefined,
    eventLogs: DefendantEventLog[] | undefined,
  ): Date | undefined {
    if (!defenderNationalId) {
      return undefined
    }

    return eventLogs
      ?.filter(
        (eventLog) =>
          eventLog.eventType === DefendantEventType.OPENED_BY_DEFENDER &&
          eventLog.nationalId === defenderNationalId,
      )
      .map((eventLog) => eventLog.created)
      .sort((a, b) => a.getTime() - b.getTime())[0]
  }

  static hasValidOpenByPrisonAdminEvent(
    eventLogs: DefendantEventLog[],
  ): boolean {
    const sentToPrisonAdminDate = DefendantEventLog.getEventLogDateByEventType(
      DefendantEventType.SENT_TO_PRISON_ADMIN,
      eventLogs,
    )
    const openedByPrisonAdminDate =
      DefendantEventLog.getEventLogDateByEventType(
        DefendantEventType.OPENED_BY_PRISON_ADMIN,
        eventLogs,
      )
    return Boolean(
      sentToPrisonAdminDate &&
        openedByPrisonAdminDate &&
        sentToPrisonAdminDate <= openedByPrisonAdminDate,
    )
  }

  @Column({
    type: DataType.UUID,
    primaryKey: true,
    allowNull: false,
    defaultValue: DataType.UUIDV4,
  })
  @ApiProperty({ type: String })
  id!: string

  @CreatedAt
  @ApiProperty({ type: Date })
  created!: Date

  @UpdatedAt
  @ApiProperty({ type: Date })
  modified!: Date

  @ForeignKey(() => Defendant)
  @Column({ type: DataType.UUID, allowNull: false })
  @ApiProperty({ type: String })
  defendantId!: string

  @Column({
    type: DataType.ENUM,
    allowNull: false,
    values: Object.values(DefendantEventType),
  })
  @ApiProperty({ enum: DefendantEventType })
  eventType!: DefendantEventType

  @ForeignKey(() => Case)
  @Column({ type: DataType.UUID, allowNull: false })
  @ApiProperty({ type: String })
  caseId!: string

  @ForeignKey(() => Verdict)
  @Column({ type: DataType.UUID, allowNull: true })
  @ApiPropertyOptional({ type: String })
  verdictId?: string

  @Column({ type: DataType.STRING, allowNull: true })
  @ApiPropertyOptional({ type: String })
  nationalId?: string

  @Column({ type: DataType.STRING, allowNull: true })
  @ApiPropertyOptional({ type: String })
  userRole?: string

  @Column({ type: DataType.STRING, allowNull: true })
  @ApiPropertyOptional({ type: String })
  userName?: string

  @Column({ type: DataType.STRING, allowNull: true })
  @ApiPropertyOptional({ type: String })
  userTitle?: string

  @Column({ type: DataType.STRING, allowNull: true })
  @ApiPropertyOptional({ type: String })
  institutionName?: string
}
