import { getEnteringStaggerIndices, hasLeavingKey } from './ExpandingList.logic'

describe('getEnteringStaggerIndices', () => {
  const items = (...keys: string[]) => keys

  it('should let nothing enter before the first render', () => {
    expect(getEnteringStaggerIndices(null, items('served', 'stance'))).toEqual([
      undefined,
      undefined,
    ])
  })

  it('should let nothing enter when the items are unchanged', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['served', 'stance']),
        items('served', 'stance'),
      ),
    ).toEqual([undefined, undefined])
  })

  it('should let an appended item enter', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['requirement']),
        items('requirement', 'served'),
      ),
    ).toEqual([undefined, 0])
  })

  it('should stagger several appended items in list order', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['requirement']),
        items('requirement', 'served', 'deadline'),
      ),
    ).toEqual([undefined, 0, 1])
  })

  it('should let an item that replaces another at the same count enter', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['served', 'stance']),
        items('served', 'appealed'),
      ),
    ).toEqual([undefined, 0])
  })

  it('should let the first item enter when it is the one replaced', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['requirement', 'deadline']),
        items('served', 'deadline'),
      ),
    ).toEqual([0, undefined])
  })

  it('should stagger entering items by their order among each other, not their position', () => {
    expect(
      getEnteringStaggerIndices(
        new Set(['a', 'b', 'c']),
        items('a', 'x', 'c', 'y'),
      ),
    ).toEqual([undefined, 0, undefined, 1])
  })

  it('should let nothing enter when items are only removed', () => {
    expect(
      getEnteringStaggerIndices(new Set(['served', 'stance']), items('served')),
    ).toEqual([undefined])
  })

  it('should let every item enter when the list was empty', () => {
    expect(
      getEnteringStaggerIndices(new Set(), items('served', 'stance')),
    ).toEqual([0, 1])
  })
})

describe('hasLeavingKey', () => {
  it.each`
    change                    | previous                | current                 | expected
    ${'on the first render'}  | ${null}                 | ${['served']}           | ${false}
    ${'when nothing changes'} | ${['served', 'stance']} | ${['served', 'stance']} | ${false}
    ${'when one is appended'} | ${['served']}           | ${['served', 'stance']} | ${false}
    ${'when one is removed'}  | ${['served', 'stance']} | ${['served']}           | ${true}
    ${'when one is replaced'} | ${['served', 'stance']} | ${['served', 'appeal']} | ${true}
  `(
    'should be $expected $change',
    ({
      previous,
      current,
      expected,
    }: {
      previous: string[] | null
      current: string[]
      expected: boolean
    }) => {
      expect(hasLeavingKey(previous && new Set(previous), current)).toBe(
        expected,
      )
    },
  )
})
