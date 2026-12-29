import type { FC } from 'react'
import { useContext } from 'react'
import { useRouter } from 'next/router'

import {
  Feature,
  isCompletedCase,
  isDefenceUser,
  isPrisonAdminUser,
  isPublicProsecutionOfficeUser,
} from '@judicial/judicial-system/types'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import type { AppealCase } from '@judicial/judicial-system-web/src/graphql/schema'
import { isNonEmptyArray } from '@judicial/judicial-system-web/src/utils/arrayHelpers'

import InfoCard from './InfoCard'
import {
  getAppealVerdictReviewSectionItems,
  getCourtOfAppealsMemberItems,
  isPrisonAdminOnCourtOfAppealsVerdict,
  resolveClosedIndictmentAppealCase,
  shouldShowVerdictAppealOutcome,
} from './InfoCardClosedIndictment.logic'
import useInfoCardItems from './useInfoCardItems'

export interface Props {
  displayAppealExpirationInfo?: boolean
  displayVerdictViewDate?: boolean
  displaySentToPrisonAdminDate?: boolean
  // The day the indictment was issued. Shown unless turned off.
  displayIndictmentCreated?: boolean
  // How the verdict appeal ended and when, in the Court of Appeals section.
  // Shown, to those it is released to, unless turned off.
  displayVerdictAppealOutcome?: boolean
  // The appeal the Court of Appeals section describes. Left undefined, the
  // card takes the appeal named in the query string, or when none is named the
  // case level appeal, then a completed verdict appeal. Defence users get a
  // verdict appeal that is still running ahead of both. Null means there is no
  // appeal to describe.
  appealCase?: AppealCase | null
}

const InfoCardClosedIndictment: FC<Props> = (props) => {
  const { workingCase } = useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features } = useContext(FeatureContext)
  const isIndictmentAppealEnabled = features.includes(Feature.INDICTMENT_APPEAL)
  const router = useRouter()
  const queryValue = router.query?.appealCaseId
  const appealCaseId = typeof queryValue === 'string' ? queryValue : undefined
  // The appeal this page is about - the same one the items below read, so the
  // section appears exactly when that appeal has a case number.
  const targetAppealCase = resolveClosedIndictmentAppealCase(
    workingCase,
    props.appealCase,
    appealCaseId,
    user,
    isIndictmentAppealEnabled,
  )
  // Once the verdict appeal is completed the prison administration's review
  // block is about the Court of Appeals' verdict, with no district court
  // fallback for what is missing.
  const isAppealVerdictReview = isPrisonAdminOnCourtOfAppealsVerdict(
    workingCase,
    user,
    isIndictmentAppealEnabled,
  )

  const {
    defendants,
    cancelledAndDismissedDefendants,
    policeCaseNumbers,
    courtCaseNumber,
    prosecutorsOffice,
    mergeCase,
    court,
    prosecutor,
    judge,
    offenses,
    indictmentReviewer,
    indictmentReviewDecision,
    indictmentReviewedDate,
    appealVerdictReviewer,
    appealVerdictReviewDecision,
    appealVerdictReviewedDate,
    indictmentCreated,
    civilClaimants,
    registrar,
    appealCaseNumber,
    appealAssistant,
    appealProsecutor,
    appealJudges,
    appealRulingDecision,
    appealRulingDate,
    linkedCaseSections,
  } = useInfoCardItems('h4', targetAppealCase ?? null)

  const appealVerdictReviewItems = isAppealVerdictReview
    ? getAppealVerdictReviewSectionItems(workingCase, {
        reviewer: appealVerdictReviewer,
        decision: appealVerdictReviewDecision,
        reviewedDate: appealVerdictReviewedDate,
      })
    : []

  const {
    displayAppealExpirationInfo,
    displayVerdictViewDate,
    displaySentToPrisonAdminDate,
    displayIndictmentCreated = true,
    displayVerdictAppealOutcome = true,
  } = props

  const excludedDefendants =
    isDefenceUser(user) && isCompletedCase(workingCase.state)
      ? []
      : workingCase.defendants?.filter(
          (defendant) => defendant.indictmentCancelledOrDismissedState !== null,
        )

  return (
    <InfoCard
      sections={[
        {
          id: 'defendants-section',
          items: [
            defendants({
              caseType: workingCase.type,
              displayAppealExpirationInfo,
              displayVerdictViewDate,
              displaySentToPrisonAdminDate,
            }),
          ],
        },
        ...(workingCase.hasCivilClaims
          ? [{ id: 'civil-claimant-section', items: [civilClaimants] }]
          : []),
        {
          id: 'case-info-section',
          items: [
            ...(displayIndictmentCreated ? [indictmentCreated] : []),
            policeCaseNumbers,
            courtCaseNumber,
            prosecutorsOffice,
            mergeCase,
            court,
            prosecutor(workingCase.type),
            judge,
            ...(workingCase.registrar ? [registrar] : []),
            offenses,
          ],
          columns: 2,
        },
        // The cases this one was merged with or split from. They belong here
        // just as much as on the active card - a case does not stop having
        // been merged when it closes.
        ...linkedCaseSections,
        ...(targetAppealCase?.appealCaseNumber
          ? [
              {
                id: 'court-of-appeal-section',
                items: [
                  ...getCourtOfAppealsMemberItems(
                    targetAppealCase,
                    workingCase.appealProsecutor?.name,
                    {
                      appealCaseNumber,
                      appealProsecutor,
                      appealJudges,
                      appealAssistant,
                    },
                  ),
                  ...(displayVerdictAppealOutcome &&
                  shouldShowVerdictAppealOutcome(targetAppealCase, user)
                    ? [
                        appealRulingDecision,
                        ...(targetAppealCase?.appealRulingDate
                          ? [appealRulingDate]
                          : []),
                      ]
                    : []),
                ],
                columns: 2,
              },
            ]
          : []),
        ...(isAppealVerdictReview
          ? isNonEmptyArray(appealVerdictReviewItems)
            ? [
                {
                  id: 'additional-data-section',
                  items: appealVerdictReviewItems,
                  columns: 2,
                },
              ]
            : []
          : workingCase.indictmentReviewer?.name &&
            (isPublicProsecutionOfficeUser(user) || isPrisonAdminUser(user))
          ? [
              {
                id: 'additional-data-section',
                items: [
                  indictmentReviewer,
                  ...(workingCase.defendants?.some(
                    (d) => d.indictmentReviewDecision,
                  )
                    ? [indictmentReviewDecision]
                    : []),
                  ...(workingCase.indictmentReviewedDate
                    ? [
                        indictmentReviewedDate(
                          workingCase.indictmentReviewedDate,
                        ),
                      ]
                    : []),
                ],
                columns: 2,
              },
            ]
          : []),
        ...(isNonEmptyArray(excludedDefendants)
          ? [
              {
                id: 'cancelled-and-dismissed-defendants-section',
                items:
                  excludedDefendants.map((defendant) =>
                    cancelledAndDismissedDefendants(defendant),
                  ) || [],
                columns: 2,
              },
            ]
          : []),
      ]}
    />
  )
}

export default InfoCardClosedIndictment
