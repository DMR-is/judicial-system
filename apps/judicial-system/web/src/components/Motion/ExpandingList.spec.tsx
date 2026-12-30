import { act, render, screen, waitFor } from '@testing-library/react'

import ExpandingList from './ExpandingList'

let mockReduceMotion = false

jest.mock('motion/react', () => ({
  ...jest.requireActual('motion/react'),
  useReducedMotion: () => mockReduceMotion,
}))

const renderList = (items: string[], hasContentBefore = false) => (
  <ExpandingList
    items={items}
    getKey={(item) => item}
    renderItem={(item) => <p>{item}</p>}
    gap={16}
    hasContentBefore={hasContentBefore}
  />
)

describe('ExpandingList', () => {
  beforeEach(() => {
    mockReduceMotion = false
  })

  it('shows its items in order', () => {
    render(renderList(['Anna', 'Björn']))

    expect(screen.getAllByRole('paragraph').map((p) => p.textContent)).toEqual([
      'Anna',
      'Björn',
    ])
  })

  it('shows an added item at once', () => {
    const { rerender } = render(renderList(['Anna']))

    rerender(renderList(['Anna', 'Björn']))

    expect(screen.getByText('Björn')).toBeInTheDocument()
  })

  // What a keyed list gives over a positional one: the row that leaves is the
  // one taken away, not the last one, and the rows around it stay put.
  it('keeps a removed item until its closing animation ends, and only that one', async () => {
    const { rerender } = render(renderList(['Anna', 'Björn', 'Dóra']))

    rerender(renderList(['Anna', 'Dóra']))

    expect(screen.getByText('Björn')).toBeInTheDocument()

    await waitFor(() =>
      expect(screen.queryByText('Björn')).not.toBeInTheDocument(),
    )
    expect(screen.getAllByRole('paragraph').map((p) => p.textContent)).toEqual([
      'Anna',
      'Dóra',
    ])
  })

  it('does not clip items that are on the page from the start', () => {
    render(renderList(['Anna']))

    expect(screen.getByText('Anna').parentElement).toHaveStyle({
      overflow: 'visible',
    })
  })

  // What a select inside a row depends on: once the row is open its menu
  // must not be cut off.
  it('clips an added item while it opens and stops once it is open', async () => {
    const { rerender } = render(renderList(['Anna']))

    rerender(renderList(['Anna', 'Björn']))

    const block = screen.getByText('Björn').parentElement

    expect(block).toHaveStyle({ overflow: 'hidden' })

    await waitFor(() => expect(block).toHaveStyle({ overflow: 'visible' }))
  })

  // An item of no height still holds a row gap of its container. It starts
  // with a margin that cancels the gap, or the container jumps by one gap
  // as the item is added.
  it('starts an added item hidden and closed up to the item above it', () => {
    const { rerender } = render(renderList(['Anna']))

    rerender(renderList(['Anna', 'Björn']))

    expect(screen.getByText('Anna').parentElement).not.toHaveStyle({
      opacity: 0,
    })
    expect(screen.getByText('Björn').parentElement).toHaveStyle({
      opacity: 0,
      height: '0px',
      marginTop: '-16px',
      marginBottom: '0px',
    })
  })

  // With nothing above it a negative top margin would pull the item out
  // over the top edge of its container, so what is below closes up instead.
  it.each`
    hasContentBefore | marginTop  | marginBottom
    ${false}         | ${'0px'}   | ${'-16px'}
    ${true}          | ${'-16px'} | ${'0px'}
  `(
    'starts an added first item with margins $marginTop and $marginBottom when content before it is $hasContentBefore',
    ({ hasContentBefore, marginTop, marginBottom }) => {
      const { rerender } = render(renderList(['Björn'], hasContentBefore))

      rerender(renderList(['Anna', 'Björn'], hasContentBefore))

      expect(screen.getByText('Anna').parentElement).toHaveStyle({
        marginTop,
        marginBottom,
      })
    },
  )

  // Counted in frames and not in time: an animated item is still hidden after
  // a few frames, while a slow machine cannot make an instant one late.
  it('shows an added item at full size at once when motion is reduced', async () => {
    mockReduceMotion = true

    const { rerender } = render(renderList(['Anna']))

    rerender(renderList(['Anna', 'Björn']))

    await act(async () => {
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
    })

    expect(screen.getByText('Björn').parentElement).toHaveStyle({
      opacity: 1,
      height: 'auto',
    })
  })
})
