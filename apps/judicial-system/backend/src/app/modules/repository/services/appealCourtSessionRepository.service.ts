import { Op, Transaction } from 'sequelize'

import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@judicial/logging'

import { AppealCourtSessionType } from '@judicial/judicial-system/types'

import { AppealCourtSession } from '../models/appealCourtSession.model'

export type CreateAppealCourtSession = {
  caseId: string
  appealCaseId: string
  sessionType: AppealCourtSessionType
  sessionDate: Date
  courtRoom?: string | null
  bookingId?: string
}

export type UpdateAppealCourtSession = Partial<
  Pick<
    CreateAppealCourtSession,
    'sessionType' | 'sessionDate' | 'courtRoom' | 'bookingId'
  >
>

@Injectable()
export class AppealCourtSessionRepositoryService {
  constructor(
    @InjectModel(AppealCourtSession)
    private readonly appealCourtSessionModel: typeof AppealCourtSession,
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
  ) {}

  async create(
    data: CreateAppealCourtSession,
    options: { transaction: Transaction },
  ): Promise<AppealCourtSession> {
    try {
      this.logger.debug(
        `Creating an appeal court session for case ${data.caseId} and appeal case ${data.appealCaseId}`,
      )

      const result = await this.appealCourtSessionModel.create(data, {
        transaction: options.transaction,
      })

      this.logger.debug(`Created appeal court session ${result.id}`)

      return result
    } catch (error) {
      this.logger.error(
        `Error creating an appeal court session for case ${data.caseId}:`,
        { error },
      )

      throw error
    }
  }

  // The sessions that were read from the court's published agenda and either
  // take place at or after the given time or carry one of the given booking
  // ids, whichever appeal they belong to. The ids reach a session whose
  // booking was moved forward after its first date had passed.
  async findBookedOnAgenda(
    from: Date,
    bookingIds: string[],
    options: { transaction: Transaction },
  ): Promise<AppealCourtSession[]> {
    try {
      this.logger.debug(
        `Finding appeal court sessions booked on the agenda from ${from.toISOString()}`,
      )

      return await this.appealCourtSessionModel.findAll({
        where: {
          [Op.or]: [
            { bookingId: { [Op.ne]: null }, sessionDate: { [Op.gte]: from } },
            { bookingId: bookingIds },
          ],
        },
        transaction: options.transaction,
      })
    } catch (error) {
      this.logger.error(
        'Error finding appeal court sessions booked on the agenda:',
        { error },
      )

      throw error
    }
  }

  // The sessions of the given appeals that the court's users entered by
  // hand, as opposed to those read from the court's published agenda.
  async findEnteredByHand(
    appealCaseIds: string[],
    options: { transaction: Transaction },
  ): Promise<AppealCourtSession[]> {
    if (appealCaseIds.length === 0) {
      return []
    }

    try {
      this.logger.debug(
        `Finding appeal court sessions entered by hand in ${appealCaseIds.length} appeal cases`,
      )

      return await this.appealCourtSessionModel.findAll({
        where: { appealCaseId: appealCaseIds, bookingId: null },
        transaction: options.transaction,
      })
    } catch (error) {
      this.logger.error(
        'Error finding appeal court sessions entered by hand:',
        { error },
      )

      throw error
    }
  }

  // Scoped to the appeal as well as the id, so a session id from another
  // appeal cannot be written through this one's route.
  async update(
    id: string,
    appealCaseId: string,
    data: UpdateAppealCourtSession,
    options: { transaction: Transaction },
  ): Promise<AppealCourtSession> {
    try {
      this.logger.debug(
        `Updating appeal court session ${id} of appeal case ${appealCaseId} with data:`,
        { data: Object.keys(data) },
      )

      const [numberOfAffectedRows, updated] =
        await this.appealCourtSessionModel.update(data, {
          where: { id, appealCaseId },
          transaction: options.transaction,
          returning: true,
        })

      if (numberOfAffectedRows < 1 || !updated[0]) {
        throw new InternalServerErrorException(
          `Could not update appeal court session ${id} of appeal case ${appealCaseId}`,
        )
      }

      if (numberOfAffectedRows > 1) {
        // Tolerate failure, but log error
        this.logger.error(
          `Unexpected number of rows (${numberOfAffectedRows}) affected when updating appeal court session ${id} of appeal case ${appealCaseId}`,
        )
      }

      this.logger.debug(`Updated appeal court session ${id}`)

      return updated[0]
    } catch (error) {
      this.logger.error(
        `Error updating appeal court session ${id} of appeal case ${appealCaseId}:`,
        { error },
      )

      throw error
    }
  }

  async delete(
    id: string,
    appealCaseId: string,
    options: { transaction: Transaction },
  ): Promise<boolean> {
    try {
      this.logger.debug(
        `Deleting appeal court session ${id} of appeal case ${appealCaseId}`,
      )

      const numberOfDeletedRows = await this.appealCourtSessionModel.destroy({
        where: { id, appealCaseId },
        transaction: options.transaction,
      })

      if (numberOfDeletedRows < 1) {
        throw new InternalServerErrorException(
          `Could not delete appeal court session ${id} of appeal case ${appealCaseId}`,
        )
      }

      if (numberOfDeletedRows > 1) {
        // Tolerate failure, but log error
        this.logger.error(
          `Unexpected number of rows (${numberOfDeletedRows}) affected when deleting appeal court session ${id} of appeal case ${appealCaseId}`,
        )
      }

      this.logger.debug(`Deleted appeal court session ${id}`)

      return true
    } catch (error) {
      this.logger.error(
        `Error deleting appeal court session ${id} of appeal case ${appealCaseId}:`,
        { error },
      )

      throw error
    }
  }
}
