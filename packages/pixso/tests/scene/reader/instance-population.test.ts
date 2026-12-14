import { expect, test } from 'bun:test'

import { canvas, graphOf, guid, layer, size } from '../fixture'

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
