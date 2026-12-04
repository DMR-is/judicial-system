import { useCallback, useContext } from 'react'
import { useIntl } from 'react-intl'
import { useRouter } from 'next/router'

import { AlertMessage, Box } from '@judicial/island-ui/core'
import {
  DISTRICT_COURT_INDICTMENT_CASE_COURT_OVERVIEW_ROUTE,
  DISTRICT_COURT_INDICTMENT_CASE_SUBPOENA_ROUTE,
  DISTRICT_COURT_INVESTIGATION_CASE_OVERVIEW_ROUTE,
  DISTRICT_COURT_RESTRICTION_CASE_COURT_OVERVIEW_ROUTE,
  getStandardUserDashboardRoute,
} from '@judicial/judicial-system/consts'
import {
  isIndictmentCase,
  isInvestigationCase,
  isRestrictionCase,
} from '@judicial/judicial-system/types'
import { core, titles } from '@judicial/judicial-system-web/messages'
import {
  FormContentContainer,
  FormContext,
  FormFooter,
  PageHeader,
  PageLayout,
  PageTitle,
  UserContext,
} from '@judicial/judicial-system-web/src/components'
import { ProsecutorAndDefendantsEntries } from '@judicial/judicial-system-web/src/components/CaseInfo/CaseInfo'
import { Gender } from '@judicial/judicial-system-web/src/graphql/schema'
import CourtCaseNumber from '@judicial/judicial-system-web/src/routes/Court/components/CourtCaseNumber/CourtCaseNumber'
import { ProsecutorSection } from '@judicial/judicial-system-web/src/routes/Prosecutor/components'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import { getDefendantPleaText } from '@judicial/judicial-system-web/src/utils/utils'
import { isReceptionAndAssignmentStepValid } from '@judicial/judicial-system-web/src/utils/validate'

import SelectCourtOfficials from './SelectCourtOfficials/SelectCourtOfficials'
import { receptionAndAssignment as strings } from './ReceptionAndAssignment.strings'

const ReceptionAndAssignment = () => {
  const { user } = useContext(UserContext)
  const router = useRouter()
  const { formatMessage } = useIntl()

  const { workingCase, isLoadingWorkingCase, caseNotFound } =
    useContext(FormContext)

  const getNextRoute = isRestrictionCase(workingCase.type)
    ? DISTRICT_COURT_RESTRICTION_CASE_COURT_OVERVIEW_ROUTE
    : isInvestigationCase(workingCase.type)
    ? DISTRICT_COURT_INVESTIGATION_CASE_OVERVIEW_ROUTE
    : DISTRICT_COURT_INDICTMENT_CASE_SUBPOENA_ROUTE

  const stepIsValid = isReceptionAndAssignmentStepValid(workingCase)
  const isIndictment = isIndictmentCase(workingCase.type)
  const handleNavigationTo = useCallback(
    (destination: string) => router.push(`${destination}/${workingCase.id}`),
    [router, workingCase.id],
  )
  const defendantPleas = workingCase.defendants
    ?.map((defendant, index) => {
      if (
        defendant.defendantPlea !== null &&
        defendant.defendantPlea !== undefined
      ) {
        return (
          <Box
            key={defendant.id}
            component="span"
            display="block"
            marginBottom={index === workingCase.defendants?.length ? 0 : 1}
          >
            {formatMessage(
              {
                id: strings.defendantPleaAlertMessage,
                defaultMessage: strings.defendantPleaAlertMessage,
              },
              {
                defendantGender: defendant.gender ?? Gender.MALE,
                nameAndPlea: getDefendantPleaText(
                  defendant.name,
                  defendant.defendantPlea,
                ),
              },
            )}
          </Box>
        )
      } else {
        return null
      }
    })
    .filter((plea) => plea !== null)

  return (
    <PageLayout
      workingCase={workingCase}
      isLoading={isLoadingWorkingCase}
      notFound={caseNotFound}
      isValid={stepIsValid}
      onNavigationTo={handleNavigationTo}
    >
      <PageHeader title={titles.court.shared.receptionAndAssignment} />
      <FormContentContainer>
        {isIndictment && workingCase.comments && (
          <Box
            marginBottom={defendantPleas && defendantPleas.length > 0 ? 2 : 5}
          >
            <AlertMessage
              title={strings.commentsTitle}
              message={workingCase.comments}
              type="warning"
            />
          </Box>
        )}
        {isIndictment && defendantPleas && defendantPleas.length > 0 && (
          <Box marginBottom={3}>
            <AlertMessage
              title={formatMessage(
                {
                  id: strings.defendantPleaAlertTitle,
                  defaultMessage: strings.defendantPleaAlertTitle,
                },
                {
                  defendantCount: workingCase.defendants?.length,
                },
              )}
              message={defendantPleas}
              type="warning"
            />
          </Box>
        )}
        <PageTitle>{strings.title}</PageTitle>
        <div className={stack({ gap: 5 })}>
          <Box component="section">
            <ProsecutorAndDefendantsEntries workingCase={workingCase} />
          </Box>
          <Box component="section">
            <CourtCaseNumber />
          </Box>
          <Box component="section">
            <SelectCourtOfficials />
          </Box>
          {isIndictment && (
            <Box component="section">
              <ProsecutorSection />
            </Box>
          )}
        </div>
      </FormContentContainer>
      <FormContentContainer isFooter>
        <FormFooter
          previousUrl={
            isIndictment
              ? `${DISTRICT_COURT_INDICTMENT_CASE_COURT_OVERVIEW_ROUTE}/${workingCase.id}`
              : getStandardUserDashboardRoute(user)
          }
          actions={[
            {
              text: core.continue,
              icon: 'arrowForward',
              onClick: () => handleNavigationTo(getNextRoute),
              disabled: !stepIsValid,
              testId: 'continueButton',
            },
          ]}
        />
      </FormContentContainer>
    </PageLayout>
  )
}

export default ReceptionAndAssignment
