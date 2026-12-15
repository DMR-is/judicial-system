import type { Dispatch, FC, SetStateAction } from 'react'
import { useIntl } from 'react-intl'

import { AlertMessage, Box } from '@judicial/island-ui/core'
import { appealCorrectionLock } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { SectionHeading } from '@judicial/judicial-system-web/src/components'
import {
  AppealDecisionPartyRole,
  SessionArrangements,
} from '@judicial/judicial-system-web/src/graphql/schema'
import useCaseAppealDecision from '@judicial/judicial-system-web/src/utils/hooks/useCaseAppealDecision'
import useSerializedSave from '@judicial/judicial-system-web/src/utils/hooks/useSerializedSave'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'
import type { CaseLevelAppealParty } from '@judicial/judicial-system-web/src/utils/utils'
import {
  caseLevelAppealDecision,
  revertCaseLevelAppealDecision,
  withCaseLevelAppealDecision,
} from '@judicial/judicial-system-web/src/utils/utils'

import type { AppealChange } from '../../shared/useAppealEndOfSessionBookings'
import AppealDecisionCard from './AppealDecisionCard'
import { appealSections as m } from './AppealSections.strings'

type AppealDecisionRow = NonNullable<WorkingCase['appealDecisions']>[number]

interface Props {
  workingCase: WorkingCase
  setWorkingCase: Dispatch<SetStateAction<WorkingCase>>
  onChange?: (change: AppealChange) => void
  onAnnouncementBlur?: () => void
}

const sameParty = (
  row: {
    rulingFileId?: string | null
    partyRole?: string | null
    defendantId?: string | null
  },
  party: CaseLevelAppealParty,
) =>
  !row.rulingFileId &&
  row.partyRole === party.partyRole &&
  (row.defendantId ?? null) === (party.defendantId ?? null)

// The in-court appeal decisions of a request case's court record: one for each
// defendant - each defendant decides for itself, as in an indictment's ruling
// orders - and one for the prosecution.
const AppealSections: FC<Props> = ({
  workingCase,
  setWorkingCase,
  onChange,
  onAnnouncementBlur,
}) => {
  const { formatMessage } = useIntl()
  const { updateCaseAppealDecision } = useCaseAppealDecision()
  // Runs each party's saves one at a time and knows which row the server has
  const saveAppealDecision = useSerializedSave<AppealDecisionRow | undefined>()

  // The in-court decisions describe what happened at the ruling, so they may
  // only be edited while the court record still governs the appeal they produced
  // (see appealCorrectionLock). case.service.upsertCaseAppealDecision rejects the
  // same cases server-side - this only keeps the UI from offering them. The lock
  // reason is kept so the section can say which of the two applies.
  const lock = appealCorrectionLock(workingCase.appealCase)
  const disabled = Boolean(lock)

  // The party's own row as the working case holds it. A defendant that still
  // stands on the legacy collective row has none yet.
  const ownRow = (party: CaseLevelAppealParty) =>
    workingCase.appealDecisions?.find((row) => sameParty(row, party))

  // Puts a party's row back to the one the server holds, so the working case
  // only claims a decision the server has. The court record step is validated
  // against the working case, and a decision that never reached the server
  // (network down, backend error) would otherwise let the judge continue and
  // complete the case with an incomplete court record - the backend rejects
  // that completion, but the judge should see the problem here, where it can be
  // fixed.
  const revertAppealDecision = (
    caseId: string,
    party: CaseLevelAppealParty,
    confirmedRow: AppealDecisionRow | undefined,
  ) =>
    setWorkingCase((prev) =>
      // The page is reused across cases, so a save that fails after the judge
      // has moved on to another case must not touch that case
      prev.id !== caseId
        ? prev
        : {
            ...prev,
            appealDecisions: revertCaseLevelAppealDecision(
              prev.appealDecisions,
              confirmedRow ? [confirmedRow] : [],
              party,
            ),
          },
    )

  // Records a party's decision optimistically, persists it, and tells the
  // parent once it is on the server - the parents derive and persist the
  // end-of-session text from the decision, so a failed save must not leave
  // text describing a decision that was rolled back. Resolves to whether the
  // save succeeded and is still the party's latest: a superseded save must
  // drive nothing, since the newer one owns the row now.
  const handleDecisionChange = async (change: AppealChange) => {
    const { partyRole, defendantId, decision, announcement } = change
    const party = { partyRole, defendantId }
    const patch = { decision, announcement }
    const confirmed = ownRow(party)
    const value = withCaseLevelAppealDecision(
      workingCase.appealDecisions,
      party,
      patch,
    )?.find((row) => sameParty(row, party))

    setWorkingCase((prev) => ({
      ...prev,
      appealDecisions: withCaseLevelAppealDecision(
        prev.appealDecisions,
        party,
        patch,
      ),
    }))

    const saved = await saveAppealDecision({
      // Per case as well as per party: the component outlives a case change
      key: `${workingCase.id}:${partyRole}:${defendantId ?? ''}`,
      confirmed,
      value,
      persist: async () =>
        Boolean(
          await updateCaseAppealDecision({
            caseId: workingCase.id,
            partyRole,
            defendantId,
            decision,
            announcement,
          }),
        ),
      rollback: (confirmedRow) =>
        revertAppealDecision(workingCase.id, party, confirmedRow),
    })

    if (saved) {
      onChange?.(change)
    }

    return saved
  }

  const defendantAppealAnnouncement =
    workingCase.sessionArrangements ===
    SessionArrangements.ALL_PRESENT_SPOKESPERSON
      ? m.defendantAnnouncementAutofillSpokespersonAppealV2
      : formatMessage(
          {
            id: m.defendantAnnouncementAutofillAppealV2,
            defaultMessage: m.defendantAnnouncementAutofillAppealV2,
          },
          { caseType: workingCase.type },
        )

  const defendants = workingCase.defendants ?? []

  return (
    <>
      <SectionHeading title={m.titleV2} description={m.disclaimerV2} />
      {lock && (
        <Box marginBottom={3}>
          <AlertMessage
            type="info"
            message={
              lock === 'OUT_OF_COURT'
                ? 'Úrskurðurinn hefur verið kærður utan þinghalds og því er ekki hægt að breyta ákvörðun um kæru.'
                : 'Kæra úrskurðarins er komin til Landsréttar og því er ekki hægt að breyta ákvörðun um kæru.'
            }
          />
        </Box>
      )}
      <div className={stack({ gap: 3 })}>
        {defendants.map((defendant) => {
          const party = {
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            defendantId: defendant.id,
          }

          return (
            <AppealDecisionCard
              // A new key per case remounts the card, so a radio the judge
              // picked on one case is not shown on the next
              key={`${workingCase.id}-${defendant.id}`}
              party={party}
              idPrefix={`accused-${defendant.id}`}
              text={{
                // Named as in an indictment's ruling-order decisions, when
                // there is more than one defendant to tell apart
                title:
                  defendants.length > 1 && defendant.name
                    ? `${defendant.name} - ${m.defendantTitleV2}`
                    : m.defendantTitleV2,
                appeal: m.defendantAppealV2,
                accept: m.defendantAcceptV2,
                postpone: m.defendantPostponeV2,
                notApplicable: m.defendantNotApplicableV2,
                announcementLabel: m.defendantAnnouncementLabelV2,
                announcementPlaceholder: m.defendantAnnouncementPlaceholderV2,
                appealAnnouncement: defendantAppealAnnouncement,
              }}
              decision={caseLevelAppealDecision(
                workingCase.appealDecisions,
                party.partyRole,
                party.defendantId,
              )}
              disabled={disabled}
              onDecisionChange={handleDecisionChange}
              onAnnouncementChange={onChange}
              onAnnouncementBlur={onAnnouncementBlur}
            />
          )
        })}
        <AppealDecisionCard
          key={`${workingCase.id}-prosecutor`}
          party={{ partyRole: AppealDecisionPartyRole.PROSECUTOR }}
          idPrefix="prosecutor"
          text={{
            title: m.prosecutorTitleV2,
            appeal: m.prosecutorAppealV2,
            accept: m.prosecutorAcceptV2,
            postpone: m.prosecutorPostponeV2,
            notApplicable: m.prosecutorNotApplicableV2,
            announcementLabel: m.prosecutorAnnouncementLabelV2,
            announcementPlaceholder: m.prosecutorAnnouncementPlaceholderV2,
            appealAnnouncement: m.prosecutorAnnoncementAutofillAppealV2,
          }}
          decision={caseLevelAppealDecision(
            workingCase.appealDecisions,
            AppealDecisionPartyRole.PROSECUTOR,
          )}
          disabled={disabled}
          onDecisionChange={handleDecisionChange}
          onAnnouncementChange={onChange}
          onAnnouncementBlur={onAnnouncementBlur}
        />
      </div>
    </>
  )
}

export default AppealSections
