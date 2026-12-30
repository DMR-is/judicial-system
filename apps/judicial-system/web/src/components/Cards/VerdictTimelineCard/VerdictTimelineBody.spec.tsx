import { act, render, screen } from '@testing-library/react'

import VerdictTimelineBody from './VerdictTimelineBody'

let mockReduceMotion = false

jest.mock('motion/react', () => ({
  ...jest.requireActual('motion/react'),
  useReducedMotion: () => mockReduceMotion,
}))

/**
 * Which items enter is decided in VerdictTimelineBody.logic.spec.ts. What is
 * left for the rendered body is that an entering item really starts from its
 * hidden state, that a settled one does not, and that reduced motion skips the
 * animation.
 */
describe('VerdictTimelineBody', () => {
  beforeEach(() => {
    mockReduceMotion = false
  })

  const item = (text: string) => ({ text })
  const bullet = (text: string) =>
    screen.getByText(`• ${text}`).parentElement as HTMLElement

  // framer-motion writes an item's `initial` state as inline style on mount and
  // never progresses the animation in jsdom, so an item that will animate in is
  // one still sitting at opacity 0, and an item that popped straight into place
  // is one that never was.
  const expectToEnterAnimated = (element: HTMLElement) =>
    expect(element).toHaveStyle({ opacity: 0 })
  const expectToBeSettled = (element: HTMLElement) =>
    expect(element).not.toHaveStyle({ opacity: 0 })

  it('should render every item settled on the first render', () => {
    render(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('served'), item('stance')]}
      />,
    )

    expectToBeSettled(bullet('served'))
    expectToBeSettled(bullet('stance'))
  })

  it('should let an item replacing another enter from hidden', () => {
    const { rerender } = render(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('served'), item('stance')]}
      />,
    )

    rerender(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('served'), item('appealed')]}
      />,
    )

    expectToBeSettled(bullet('served'))
    expectToEnterAnimated(bullet('appealed'))
  })

  it('should let an appended item enter from hidden', () => {
    const { rerender } = render(
      <VerdictTimelineBody eyebrow="Jón" items={[item('requirement')]} />,
    )

    rerender(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('requirement'), item('served')]}
      />,
    )

    expectToBeSettled(bullet('requirement'))
    expectToEnterAnimated(bullet('served'))
  })

  // The bullet stays open while FadeSwap changes its text, so the list does
  // not close one row and open another. FadeSwap plays the old text out first,
  // which jsdom never finishes, so the old text is what is still on screen.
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
    expect(row).not.toHaveStyle({ height: '0px' })
    expectToBeSettled(bullet('served'))
  })

  // Counted in frames and not in time: an animated line is still hidden after
  // a few frames, while a slow machine cannot make an instant one late.
  it('should show an appended item at once when motion is reduced', async () => {
    mockReduceMotion = true

    const { rerender } = render(
      <VerdictTimelineBody eyebrow="Jón" items={[item('requirement')]} />,
    )

    rerender(
      <VerdictTimelineBody
        eyebrow="Jón"
        items={[item('requirement'), item('served')]}
      />,
    )

    await act(async () => {
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
    })

    expect(bullet('served')).toHaveStyle({ opacity: 1, height: 'auto' })
  })
})
