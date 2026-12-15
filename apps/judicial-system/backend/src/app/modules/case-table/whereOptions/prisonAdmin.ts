import { fn, Op } from 'sequelize'

import { IndictmentCaseReviewDecision } from '@judicial/judicial-system/types'

import {
  CaseWhereOptions,
  expandCasesWithDefendantsOnVerdictInEffect,
} from '../caseTable.types'
import {
  prisonAdminIndictmentsAccessWhereOptions,
  prisonAdminRequestCasesAccessWhereOptions,
} from './access'
import { buildHasCompletedVerdictAppealCondition } from './conditions'

// Prison admin restriction cases

export const prisonAdminRequestCasesActiveWhereOptions =
  (): CaseWhereOptions => ({
    where: {
      [Op.and]: [
        prisonAdminRequestCasesAccessWhereOptions,
        { valid_to_date: { [Op.or]: [null, { [Op.gte]: fn('NOW') }] } },
      ],
    },
  })

export const prisonAdminRequestCasesDoneWhereOptions =
  (): CaseWhereOptions => ({
    where: {
      [Op.and]: [
        prisonAdminRequestCasesAccessWhereOptions,
        { valid_to_date: { [Op.lt]: fn('NOW') } },
      ],
    },
  })

// Prison admin indictments

// A defendant sent to the prison admin, on either verdict. The district court
// verdict is sent once the reviewer has accepted it; a court of appeals
// verdict is sent with no such decision on record, so the completed verdict
// appeal stands in for it - the rule of the public prosecution office's list
// of sent defendants, and of buildIsSentToPrisonAdminExistsCondition, which
// gives the prison admin the case at all.
const isSentToPrisonAdmin = {
  [Op.and]: [
    { is_sent_to_prison_admin: true },
    {
      [Op.or]: [
        { indictment_review_decision: IndictmentCaseReviewDecision.ACCEPT },
        buildHasCompletedVerdictAppealCondition(true),
      ],
    },
  ],
}

export const prisonAdminIndictmentsSentToPrisonAdminWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            isSentToPrisonAdmin,
            { is_registered_in_prison_system: { [Op.not]: true } },
          ],
        },
      },
    },
    where: prisonAdminIndictmentsAccessWhereOptions,
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })

export const prisonAdminIndictmentsRegisteredRulingWhereOptions =
  (): CaseWhereOptions => ({
    includes: {
      defendants: {
        attributes: [],
        required: true,
        where: {
          [Op.and]: [
            isSentToPrisonAdmin,
            { is_registered_in_prison_system: true },
          ],
        },
      },
    },
    where: prisonAdminIndictmentsAccessWhereOptions,
    displayCases: expandCasesWithDefendantsOnVerdictInEffect,
  })
