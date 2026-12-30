import { render, screen } from '@testing-library/react'

import VerdictTimelineBody from './VerdictTimelineBody'

/**
 * How a bullet opens and closes belongs to ExpandingList and its specs. What
 * is left for the body is which bullet is the same bullet across renders.
 */
describe('VerdictTimelineBody', () => {
  const item = (text: string) => ({ text })

  // The bullet stays open while FadeSwap changes its text, so the list does
  // not close one row and open another. FadeSwap plays the old text out
  // before it shows the new one, so right after the change only the old text
  // is on screen. Were the bullet named by its text, the new text would be
  // there at once, in a row of its own.
  it('should keep an item with an id in place when its text changes', () => {
    const { rerender } = render(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('served'), { id: 'stance', text: 'postpones' }]}
      />,
    )
    const row = screen.getByText('• postpones').closest('div')
      ?.parentElement as HTMLElement

    rerender(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('served'), { id: 'stance', text: 'accepts' }]}
      />,
    )

    expect(row).toBeInTheDocument()
    expect(screen.getByText('• postpones')).toBeInTheDocument()
    expect(screen.queryByText('• accepts')).not.toBeInTheDocument()
  })
})
