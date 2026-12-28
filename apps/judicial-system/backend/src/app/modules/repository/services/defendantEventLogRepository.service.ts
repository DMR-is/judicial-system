import { Transaction } from 'sequelize'

import { Inject, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import { DefendantEventType, User } from '@judicial/judicial-system/types'

import { DefendantEventLog } from '../models/defendantEventLog.model'

@Injectable()
export class DefendantEventLogRepositoryService {
  constructor(
    @InjectModel(DefendantEventLog)
    private readonly defendantEventLogModel: typeof DefendantEventLog,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  async createWithUser(
    eventType: DefendantEventType,
    caseId: string,
    defendantId: string,
    user: User,
    transaction: Transaction,
    options?: { created?: Date; verdictId?: string },
  ): Promise<void> {
    await this.create(
      {
        eventType,
        caseId,
        defendantId,
        nationalId: user.nationalId,
        userRole: user.role,
        userName: user.name,
        userTitle: user.title,
        institutionName: user.institution?.name,
        ...(options?.created ? { created: options.created } : {}),
        ...(options?.verdictId ? { verdictId: options.verdictId } : {}),
      },
      { transaction },
    )
  }

  async create(
    data: Partial<DefendantEventLog>,
    options: { transaction: Transaction },
  ): Promise<DefendantEventLog> {
    try {
      this.logger.debug(
        `Creating a new defendant event log for defendant ${data.defendantId} of case ${data.caseId} with event type ${data.eventType}`,
      )

      const result = await this.defendantEventLogModel.create(data, options)

      this.logger.debug(
        `Created a new defendant event log ${result.id} for defendant ${data.defendantId} of case ${data.caseId}`,
      )

      return result
    } catch (error) {
      this.logger.error(
        `Error creating a new defendant event log for defendant ${data.defendantId} of case ${data.caseId} with event type ${data.eventType}:`,
        { error },
      )

      throw error
    }
  }

  // Records that the user opened the case as the defender of each of the
  // defendants. A single INSERT ... ON CONFLICT DO NOTHING on the unique index
  // over defendant and defender, so an opening already on record stays as it is
  // and two requests racing to record the same one do not fail.
  async recordOpenedByDefender(
    caseId: string,
    defendantIds: string[],
    user: User,
    options: { transaction: Transaction },
  ): Promise<void> {
    try {
      this.logger.debug(
        `Recording that case ${caseId} was opened by the defender of defendants ${defendantIds.join(
          ', ',
        )}`,
      )

      await this.defendantEventLogModel.bulkCreate(
        defendantIds.map((defendantId) => ({
          eventType: DefendantEventType.OPENED_BY_DEFENDER,
          caseId,
          defendantId,
          nationalId: user.nationalId,
          userRole: user.role,
          userName: user.name,
          userTitle: user.title,
          institutionName: user.institution?.name,
        })),
        { transaction: options.transaction, ignoreDuplicates: true },
      )
    } catch (error) {
      this.logger.error(
        `Error recording that case ${caseId} was opened by the defender of defendants ${defendantIds.join(
          ', ',
        )}:`,
        { error },
      )

      throw error
    }
  }

  // The rows reference the defendant without a cascade, so the service
  // deleting the defendant has to clear them first. Only the openings go: a
  // defendant with any other event on record is still refused deletion.
  async deleteOpenedByDefender(
    caseId: string,
    defendantId: string,
    options: { transaction: Transaction },
  ): Promise<number> {
    try {
      this.logger.debug(
        `Deleting the defender openings of defendant ${defendantId} of case ${caseId}`,
      )

      return await this.defendantEventLogModel.destroy({
        where: {
          caseId,
          defendantId,
          eventType: DefendantEventType.OPENED_BY_DEFENDER,
        },
        transaction: options.transaction,
      })
    } catch (error) {
      this.logger.error(
        `Error deleting the defender openings of defendant ${defendantId} of case ${caseId}:`,
        { error },
      )

      throw error
    }
  }

  // Moves every event log of a defendant to another case, when the defendant is
  // split off into a case of their own. Returns the number of event logs moved.
  async moveAllForDefendantToCase(
    caseId: string,
    defendantId: string,
    newCaseId: string,
    options: { transaction: Transaction },
  ): Promise<number> {
    try {
      this.logger.debug(
        `Moving the event logs of defendant ${defendantId} from case ${caseId} to case ${newCaseId}`,
      )

      const [numberOfAffectedRows] = await this.defendantEventLogModel.update(
        { caseId: newCaseId },
        { where: { caseId, defendantId }, transaction: options.transaction },
      )

      this.logger.debug(
        `Moved ${numberOfAffectedRows} event logs of defendant ${defendantId} from case ${caseId} to case ${newCaseId}`,
      )

      return numberOfAffectedRows
    } catch (error) {
      this.logger.error(
        `Error moving the event logs of defendant ${defendantId} from case ${caseId} to case ${newCaseId}:`,
        { error },
      )

      throw error
    }
  }
}
