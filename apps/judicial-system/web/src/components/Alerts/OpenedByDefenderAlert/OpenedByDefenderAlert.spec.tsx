import { render, screen } from '@testing-library/react'

import type { WorkingCase } from '@judicial/judicial-system-web/src/components'

import OpenedByDefenderAlert from './OpenedByDefenderAlert'

describe('OpenedByDefenderAlert', () => {
  it('names the defendants whose defender has opened the case', async () => {
    const workingCase = {
      id: 'case-1',
      openedByDefender: '2026-11-05T13:41:00.000Z',
      defendants: [
        {
          id: 'defendant-1',
          name: 'Jón Jónsson',
          defenderNationalId: '0000000001',
          openedByDefenderDate: '2026-11-05T13:41:00.000Z',
        },
        {
          id: 'defendant-2',
          name: 'Anna Önnudóttir',
          defenderNationalId: '0000000002',
        },
      ],
    } as WorkingCase

    render(<OpenedByDefenderAlert workingCase={workingCase} />)

    expect(await screen.findByText(/Jón Jónsson/)).toBeInTheDocument()
  })
})
