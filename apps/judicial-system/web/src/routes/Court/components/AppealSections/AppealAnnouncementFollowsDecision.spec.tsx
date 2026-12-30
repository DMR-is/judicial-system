import type { ContextType, FC } from 'react'
import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import {
  AppealDecisionPartyRole,
  CaseType,
  SessionArrangements,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { mockCase } from '@judicial/judicial-system-web/src/utils/mocks'
import { IntlProviderWrapper } from '@judicial/judicial-system-web/src/utils/testHelpers'
import { caseLevelAppealAnnouncement } from '@judicial/judicial-system-web/src/utils/utils'

import AppealSections from './AppealSections'

const mockUpdateCaseAppealDecision = jest.fn()

jest.mock(
  '@judicial/judicial-system-web/src/utils/hooks/useCaseAppealDecision',
  () => ({
    __esModule: true,
    default: () => ({ updateCaseAppealDecision: mockUpdateCaseAppealDecision }),
  }),
)

const defendantId = 'defendant_id'
const typed = 'Yfirlýsing sem dómari skrifaði'

const parties = [
  {
    name: 'defendant',
    idPrefix: `accused-${defendantId}`,
    party: { partyRole: AppealDecisionPartyRole.DEFENDANT, defendantId },
    appealAnnouncement:
      'Varnaraðili kærir úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi, en til vara að gæsluvarðhaldi verði markaður skemmri tími/ honum verði gert að sæta farbanni í stað gæsluvarðahalds.',
  },
  {
    name: 'prosecutor',
    idPrefix: 'prosecutor',
    party: {
      partyRole: AppealDecisionPartyRole.PROSECUTOR,
      defendantId: undefined,
    },
    appealAnnouncement:
      'Sækjandi kærir úrskurðinn í því skyni að úrskurðurinn verði felldur úr gildi og krafa hans verði tekin til greina.',
  },
]

// The announcement box runs on the real debounced hook here, unlike in
// AppealSections.spec, since what is pinned is the box and the working case -
// which the end-of-session bookings are written from - showing the same text
// once a decision replaces the announcement.
describe('AppealSections announcement after a decision', () => {
  const baseCase = {
    ...mockCase(CaseType.CUSTODY),
    sessionArrangements: SessionArrangements.ALL_PRESENT,
    defendants: [{ id: defendantId }],
  } as WorkingCase

  // Holds the working case the way FormProvider does, for both the section's
  // props and the context the announcement hook reads.
  const Harness: FC<{ onWorkingCase: (workingCase: WorkingCase) => void }> = ({
    onWorkingCase,
  }) => {
    const [workingCase, setWorkingCase] = useState(baseCase)
    onWorkingCase(workingCase)

    return (
      <IntlProviderWrapper>
        <FormContext.Provider
          value={
            { workingCase, setWorkingCase } as ContextType<typeof FormContext>
          }
        >
          <AppealSections
            workingCase={workingCase}
            setWorkingCase={setWorkingCase}
          />
        </FormContext.Provider>
      </IntlProviderWrapper>
    )
  }

  const renderHarness = () => {
    let latest = baseCase
    render(
      <Harness
        onWorkingCase={(workingCase) => {
          latest = workingCase
        }}
      />,
    )

    return { workingCase: () => latest }
  }

  const radio = (idPrefix: string, id: string) =>
    document.getElementById(`${idPrefix}-${id}`) as HTMLInputElement
  const box = (idPrefix: string) =>
    screen.getByTestId(`${idPrefix}AppealAnnouncement`) as HTMLTextAreaElement
  const typeAnnouncement = (idPrefix: string) => {
    fireEvent.change(box(idPrefix), { target: { value: typed } })
    fireEvent.blur(box(idPrefix))
  }

  beforeEach(() => {
    mockUpdateCaseAppealDecision.mockReset()
    mockUpdateCaseAppealDecision.mockResolvedValue({ id: 'decision_id' })
  })

  describe.each(parties)(
    'on the $name card',
    ({ idPrefix, party, appealAnnouncement }) => {
      const storedAnnouncement = (workingCase: WorkingCase) =>
        caseLevelAppealAnnouncement(
          workingCase.appealDecisions,
          party.partyRole,
          party.defendantId,
        ) ?? ''

      it.each(['accept', 'postpone', 'not-applicable'])(
        'empties a typed announcement when %s is picked',
        async (decision) => {
          const { workingCase } = renderHarness()
          typeAnnouncement(idPrefix)

          expect(box(idPrefix)).toHaveValue(typed)

          fireEvent.click(radio(idPrefix, decision))

          await waitFor(() => expect(box(idPrefix)).toHaveValue(''))
          expect(storedAnnouncement(workingCase())).toBe('')
          expect(mockUpdateCaseAppealDecision).toHaveBeenLastCalledWith(
            expect.objectContaining({ ...party, announcement: '' }),
          )
        },
      )

      it('replaces a typed announcement with the prefill when appeal is picked', async () => {
        const { workingCase } = renderHarness()
        typeAnnouncement(idPrefix)

        fireEvent.click(radio(idPrefix, 'appeal'))

        await waitFor(() =>
          expect(box(idPrefix)).toHaveValue(appealAnnouncement),
        )
        expect(storedAnnouncement(workingCase())).toBe(appealAnnouncement)
      })

      it('empties an edited prefill when the decision changes again', async () => {
        renderHarness()

        fireEvent.click(radio(idPrefix, 'appeal'))
        await waitFor(() =>
          expect(box(idPrefix)).toHaveValue(appealAnnouncement),
        )
        typeAnnouncement(idPrefix)
        fireEvent.click(radio(idPrefix, 'accept'))

        await waitFor(() => expect(box(idPrefix)).toHaveValue(''))
      })

      it('keeps what the judge types after picking a decision', async () => {
        const { workingCase } = renderHarness()

        fireEvent.click(radio(idPrefix, 'accept'))
        await waitFor(() =>
          expect(mockUpdateCaseAppealDecision).toHaveBeenCalledTimes(1),
        )
        typeAnnouncement(idPrefix)

        expect(box(idPrefix)).toHaveValue(typed)
        expect(storedAnnouncement(workingCase())).toBe(typed)
      })

      // The box shows the working case, so when a failed save puts the row
      // back the typed text comes back with it.
      it('shows the typed announcement again when the decision is not saved', async () => {
        const { workingCase } = renderHarness()
        typeAnnouncement(idPrefix)
        mockUpdateCaseAppealDecision.mockResolvedValue(undefined)

        fireEvent.click(radio(idPrefix, 'accept'))

        await waitFor(() => expect(radio(idPrefix, 'accept')).not.toBeChecked())
        expect(storedAnnouncement(workingCase())).toBe(typed)
        await waitFor(() => expect(box(idPrefix)).toHaveValue(typed))
      })

      it('leaves the announcement of the other party alone', async () => {
        renderHarness()
        // Throws, rather than typing into nothing, if the table ever loses
        // the other party
        const [{ idPrefix: other }] = parties.filter(
          (p) => p.idPrefix !== idPrefix,
        )
        typeAnnouncement(other)

        fireEvent.click(radio(idPrefix, 'accept'))

        await waitFor(() =>
          expect(mockUpdateCaseAppealDecision).toHaveBeenCalledTimes(2),
        )
        expect(box(other)).toHaveValue(typed)
      })
    },
  )
})
