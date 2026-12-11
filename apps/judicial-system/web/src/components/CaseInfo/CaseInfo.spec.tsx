import { IntlProvider } from 'react-intl'
import { render, screen } from '@testing-library/react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type { Defendant } from '@judicial/judicial-system-web/src/graphql/schema'
import {
  CaseState,
  CaseType,
  Gender,
} from '@judicial/judicial-system-web/src/graphql/schema'
import { createFormatMessage } from '@judicial/judicial-system-web/src/utils/testHelpers.logic'

import { CourtCaseInfo, getDefendantLabel } from './CaseInfo'

describe('getDefendantLabel - Indictment', () => {
  const formatMessage = createFormatMessage()
  const fn = (defendants: Defendant[]) =>
    getDefendantLabel(formatMessage, defendants, CaseType.INDICTMENT)

  test('should render label for female', () => {
    const defendants = [{ gender: Gender.FEMALE }] as Defendant[]
    expect(fn(defendants)).toBe('ákærða')
  })

  test('should render label for male', () => {
    const defendants = [{ gender: Gender.MALE }] as Defendant[]
    expect(fn(defendants)).toBe('ákærði')
  })

  test('should render label for other', () => {
    const defendants = [{ gender: Gender.OTHER }] as Defendant[]
    expect(fn(defendants)).toBe('ákærða')
  })

  test('should render label for missing gender', () => {
    const defendants = [{}] as Defendant[]
    expect(fn(defendants)).toBe('ákærða')
  })

  test('should render label for multiple defendants', () => {
    const defendants = [{}, {}] as Defendant[]
    expect(fn(defendants)).toBe('ákærðu')
  })
})

describe('getDefendantLabel - RestrictionCase/InvestigationCase', () => {
  const formatMessage = createFormatMessage()
  const fn = (defendants: Defendant[]) =>
    getDefendantLabel(formatMessage, defendants, CaseType.CUSTODY)

  test('should render label for signle defendant', () => {
    const defendants = [{}] as Defendant[]
    expect(fn(defendants)).toBe('varnaraðili')
  })

  test('should render label for multiple defendants', () => {
    const defendants = [{}, {}] as Defendant[]
    expect(fn(defendants)).toBe('varnaraðilar')
  })
})

describe('<CourtCaseInfo /> completed indictment', () => {
  const renderCourtCaseInfo = (
    theCase: WorkingCase,
    courtOfAppealsVerdictDate?: string | null,
  ) =>
    render(
      <IntlProvider locale="is" onError={jest.fn}>
        <CourtCaseInfo
          workingCase={theCase}
          courtOfAppealsVerdictDate={courtOfAppealsVerdictDate}
        />
      </IntlProvider>,
    )

  test('should date the court of appeals verdict when given its date', () => {
    renderCourtCaseInfo(
      {
        type: CaseType.INDICTMENT,
        state: CaseState.COMPLETED,
        rulingDate: '2026-03-23T12:00:00.000Z',
      } as WorkingCase,
      '2026-05-16T12:00:00.000Z',
    )

    expect(screen.getByText('Dómsuppkvaðning 16. maí 2026')).toBeInTheDocument()
    expect(screen.queryByText(/Máli lokið/)).not.toBeInTheDocument()
  })

  test.each([undefined, null])(
    'should keep the ruling date without a court of appeals verdict date (%p)',
    (courtOfAppealsVerdictDate) => {
      renderCourtCaseInfo(
        {
          type: CaseType.INDICTMENT,
          state: CaseState.COMPLETED,
          rulingDate: '2026-09-23T12:00:00.000Z',
        } as WorkingCase,
        courtOfAppealsVerdictDate,
      )

      expect(
        screen.getByText('Máli lokið 23. september 2026'),
      ).toBeInTheDocument()
      expect(screen.queryByText(/Dómsuppkvaðning/)).not.toBeInTheDocument()
    },
  )

  test('should render the ruling date', () => {
    renderCourtCaseInfo({
      type: CaseType.INDICTMENT,
      state: CaseState.COMPLETED,
      rulingDate: '2026-09-23T12:00:00.000Z',
    } as WorkingCase)

    expect(
      screen.getByText('Máli lokið 23. september 2026'),
    ).toBeInTheDocument()
  })

  test('should render the label without a date while the ruling date is missing', () => {
    renderCourtCaseInfo({
      type: CaseType.INDICTMENT,
      state: CaseState.COMPLETED,
      rulingDate: null,
    } as WorkingCase)

    expect(screen.getByText('Máli lokið')).toBeInTheDocument()
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument()
  })
})
