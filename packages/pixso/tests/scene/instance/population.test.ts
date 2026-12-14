import { expect, test } from 'bun:test'

import { canvas, graphOf, guid, layer, size } from '../fixture'

test('a resized empty instance still reports its lost link', () => {
  const { diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'INSTANCE', 1, { size: { x: 30, y: 20 }, symbolData: { symbolID: guid(2) } })
  ])
  expect(diagnostics).toContainEqual({
    kind: 'instance-materialized-as-frame',
    count: 1,
    examples: ['0:3']
  })
})

test('an unresolved instance inside a nested component cannot leave an incomplete live copy', () => {
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'SYMBOL', 2, { size }),
    layer(4, 'INSTANCE', 3, { size, symbolData: { symbolID: guid(5) } }),
    layer(5, 'SYMBOL', 1, { size }),
    layer(6, 'RECTANGLE', 5, { size }),
    layer(7, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  ])
  const owner = graph.getNode(nodeIds.get('0:7') ?? '')
  expect(owner?.type).toBe('FRAME')
  const nested = graph.getChildren(owner?.id ?? '')[0]
  const copy = graph.getChildren(nested.id)[0]
  expect(graph.getChildren(copy.id)).toMatchObject([{ type: 'RECTANGLE' }])
  expect(diagnostics).toContainEqual({
    kind: 'instance-materialized-as-frame',
    count: 1,
    examples: ['0:7']
  })
})

test('direct cloning respects the same depth limit as preview expansion', () => {
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    ...Array.from({ length: 65 }, (_, i) => layer(3 + i, 'FRAME', 2 + i, { size })),
    layer(70, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  ])
  expect(graph.getNode(nodeIds.get('0:70') ?? '')?.type).toBe('FRAME')
  expect(diagnostics).toContainEqual({ kind: 'instance-depth-limit', count: 1, examples: ['0:70'] })
})

test('links to later pages and expands placed instances before template instances', () => {
  const symbolData = { symbolID: guid(6) }
  const resized = {
    size,
    derivedSymbolData: [{ guidPath: { guids: [guid(7)] }, visible: false }],
    symbolData: {
      ...symbolData,
      symbolOverrides: [{ guidPath: { guids: [guid(7)] }, size: { x: 25, y: 30 } }]
    }
  }
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'INSTANCE', 2, resized),
    layer(4, 'INSTANCE', 1, resized),
    layer(5, 'INSTANCE', 1, { size, symbolData }),
    layer(8, 'CANVAS', 0, { internalOnly: true }, 'z'),
    layer(6, 'SYMBOL', 8, { size }),
    layer(7, 'RECTANGLE', 6, { size })
  ])

  const linked = graph.getNode(nodeIds.get('0:5') ?? '')
  expect(linked).toMatchObject({ type: 'INSTANCE', componentId: nodeIds.get('0:6') })
  expect(graph.getChildren(linked?.id ?? '')).toMatchObject([
    { width: 40, componentId: nodeIds.get('0:7') }
  ])
  for (const id of ['0:4', '0:3']) {
    const placed = graph.getNode(nodeIds.get(id) ?? '')
    expect(placed?.type).toBe('FRAME')
    expect(graph.getChildren(placed?.id ?? '')).toMatchObject([{ width: 25, visible: true }])
  }
  expect(diagnostics).toEqual([
    { kind: 'instance-cache-fields-not-applied', count: 2, examples: ['0:4', '0:3'] },
    { kind: 'instance-materialized-as-frame', count: 2, examples: ['0:4', '0:3'] }
  ])
})
