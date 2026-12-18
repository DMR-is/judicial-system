import type { FC } from 'react'
import { useState } from 'react'

import { Box, Input, RadioButton } from '@judicial/island-ui/core'
import {
  BlueBox,
  SectionHeading,
} from '@judicial/judicial-system-web/src/components'
import { CaseAppealDecision } from '@judicial/judicial-system-web/src/graphql/schema'
import { normalizeBlankString } from '@judicial/judicial-system-web/src/utils/formatters'
import type { CaseLevelAppealParty } from '@judicial/judicial-system-web/src/utils/utils'

import type { AppealChange } from '../../shared/useAppealEndOfSessionBookings'
import useDebouncedAppealAnnouncement from './useDebouncedAppealAnnouncement'
import * as styles from './AppealSections.css'

export interface AppealDecisionCardText {
  title: string
  appeal: string
  accept: string
  postpone: string
  notApplicable: string
  announcementLabel: string
  announcementPlaceholder: string
  // Filled into the announcement when the party appeals
  appealAnnouncement: string
}

interface Props {
  party: CaseLevelAppealParty
  // Scopes the radio group's name and the element ids, so that the cards of
  // several defendants do not share one radio group
  idPrefix: string
  text: AppealDecisionCardText
  decision?: CaseAppealDecision
  disabled: boolean
  // Saves the decision; resolves to whether it reached the server
  onDecisionChange: (change: AppealChange) => Promise<boolean>
  onAnnouncementChange?: (change: AppealChange) => void
  onAnnouncementBlur?: () => void
}

// One party's in-court appeal decision (Ákvörðun um kæru) on a request case's
// court record: the prosecution's, or one defendant's.
const AppealDecisionCard: FC<Props> = ({
  party,
  idPrefix,
  text,
  decision,
  disabled,
  onDecisionChange,
  onAnnouncementChange,
  onAnnouncementBlur,
}) => {
  // The radio the judge picked, shown until the save settles. A failed save
  // clears it, so the radio falls back to what the working case holds.
  const [checkedRadio, setCheckedRadio] = useState<CaseAppealDecision>()
  const announcementInput = useDebouncedAppealAnnouncement(party)

  const radios = [
    { value: CaseAppealDecision.APPEAL, label: text.appeal, id: 'appeal' },
    { value: CaseAppealDecision.ACCEPT, label: text.accept, id: 'accept' },
    {
      value: CaseAppealDecision.POSTPONE,
      label: text.postpone,
      id: 'postpone',
    },
    {
      value: CaseAppealDecision.NOT_APPLICABLE,
      label: text.notApplicable,
      id: 'not-applicable',
    },
  ]

  const handleDecision = async (value: CaseAppealDecision) => {
    setCheckedRadio(value)

    // A decision always replaces the announcement - the appeal prefill, or
    // nothing - so the box lets go of what the judge typed and shows the
    // announcement of the working case again, the one the end-of-session
    // bookings are written from. A failed save puts the row back, and the box
    // follows that too.
    announcementInput.reset()

    const saved = await onDecisionChange({
      ...party,
      decision: value,
      announcement:
        value === CaseAppealDecision.APPEAL ? text.appealAnnouncement : '',
    })

    if (!saved) {
      setCheckedRadio(undefined)
    }
  }

  // Blur snaps a whitespace-only announcement to '', so the parent is told
  // before it flushes text it built from the spaces.
  const handleAnnouncementBlur = () => {
    const value = announcementInput.value

    announcementInput.onBlur()

    if (value !== '' && normalizeBlankString(value) === '') {
      onAnnouncementChange?.({ ...party, announcement: '' })
    }

    onAnnouncementBlur?.()
  }

  const renderRadio = (radio: typeof radios[number]) => (
    <RadioButton
      key={radio.value}
      name={`${idPrefix}-appeal-decision`}
      id={`${idPrefix}-${radio.id}`}
      label={radio.label}
      value={radio.value}
      checked={
        checkedRadio === radio.value ||
        (!checkedRadio && decision === radio.value)
      }
      onChange={() => handleDecision(radio.value)}
      large
      backgroundColor="white"
      disabled={disabled}
    />
  )

  return (
    <BlueBox>
      <SectionHeading
        title={text.title}
        heading="h4"
        marginBottom={2}
        required
      />
      <div className={styles.gridRowEqual}>
        {radios.slice(0, 2).map(renderRadio)}
      </div>
      <div className={styles.gridRow2fr1fr}>
        {radios.slice(2).map(renderRadio)}
      </div>
      <Box>
        <Input
          name={`${idPrefix}AppealAnnouncement`}
          data-testid={`${idPrefix}AppealAnnouncement`}
          disabled={disabled}
          label={text.announcementLabel}
          value={announcementInput.value || ''}
          placeholder={text.announcementPlaceholder}
          onChange={(evt) => {
            const announcement = evt.target.value

            announcementInput.onChange(announcement)
            onAnnouncementChange?.({ ...party, announcement })
          }}
          onBlur={handleAnnouncementBlur}
          textarea
          rows={7}
        />
      </Box>
    </BlueBox>
  )
}

export default AppealDecisionCard
