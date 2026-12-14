import { expect, test } from 'bun:test'

import { addresses } from '#pixso/forward/paths.mjs'
const g = (localID) => ({ sessionID: 12, localID })
const layer = (i, t, parent, props = {}) => ({
  guid: g(i),
  type: t,
  phase: 'CREATED',
  parentIndex: { guid: g(parent), position: `!${i}` },
  ...props
})
const row = (...values) => ({ guidPath: { guids: values.map(g) }, visible: false })
function doc() {
  const master = layer(1, 'SYMBOL', 0, { overrideKey: g(90) })
  const a = layer(2, 'SYMBOL', 0),
    b = layer(3, 'SYMBOL', 0)
  const nested = layer(4, 'INSTANCE', 1, { overrideKey: g(91), symbolData: { symbolID: a.guid } })
  const one = layer(5, 'RECTANGLE', 2, { overrideKey: g(92) }),
    two = layer(6, 'RECTANGLE', 3, { overrideKey: g(92) })
  const owner = layer(7, 'INSTANCE', 0, {
    symbolData: {
      symbolID: master.guid,
      symbolOverrides: [row(90), { ...row(91), overriddenSymbolID: b.guid }, row(91, 92)]
    },
    derivedSymbolData: [row(91, 92)]
  })
  return { nodes: [master, a, b, nested, one, two, owner], owner }
}
test('resolve the same published child key in the selected master, across its actual boundary', () => {
  const { nodes, owner } = doc(),
    saved = structuredClone(nodes)
  const result = addresses(nodes)
  const paths = owner.symbolData.symbolOverrides.map((r) => result.address(r))
  expect(paths).toEqual([[g(1)], [g(4)], [g(4), g(6)]])
  expect(result.address(owner.derivedSymbolData[0])).toEqual([g(4), g(6)])
  expect(nodes).toEqual(saved)
  delete owner.symbolData.symbolOverrides[1].overriddenSymbolID
  expect(addresses(nodes).address(owner.derivedSymbolData[0])).toEqual([g(4), g(5)])
})
test('a dormant row in a replaced subtree must not bind to a different layer', () => {
  const { nodes, owner } = doc(),
    inactive = row(91, 5)
  owner.derivedSymbolData.push(inactive)
  const result = addresses(nodes)
  expect(result.address(inactive)).toEqual([g(91), g(5)])
  expect(result.unresolved).toContainEqual(
    expect.objectContaining({ owner: '12:7', kind: 'cache', path: '12:91/12:5' })
  )
})
test('ambiguous targets are not an excuse for first-match substitution', () => {
  const { nodes } = doc()
  nodes.push(layer(9, 'RECTANGLE', 3, { overrideKey: g(92) }))
  expect(() => addresses(nodes)).toThrow(/found 2|ambiguous/i)
})
