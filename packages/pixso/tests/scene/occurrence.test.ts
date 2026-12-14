import { expect, test } from 'bun:test'

import { canvas, graphOf, guid, layer, size } from './fixture'

test('enclosing override beats a nested default even when their paths use different container prefixes', () => {
  const overrides = (name: string, ...ids: number[]) => [
    { name, guidPath: { guids: ids.map(guid) } }
  ]
  const outer = layer(2, 'SYMBOL', 1, { size })
  const nested = layer(3, 'INSTANCE', 2, {
    size,
    symbolData: { symbolID: guid(4), symbolOverrides: overrides('Inner', 5, 6) }
  })
  const inner = layer(4, 'SYMBOL', 1, { size })
  const group = layer(5, 'GROUP', 4)
  const text = layer(6, 'TEXT', 5, { name: 'Template' })
  const instance = layer(7, 'INSTANCE', 1, {
    size,
    symbolData: { symbolID: guid(2), symbolOverrides: overrides('Outer', 3, 6) }
  })
  const doc = graphOf([canvas, outer, nested, inner, group, text, instance])
  const root = doc.nodeIds.get('0:7') ?? ''
  const [copiedNested] = doc.graph.getChildren(root)
  const [copiedGroup] = doc.graph.getChildren(copiedNested.id)
  expect(doc.graph.getChildren(copiedGroup.id)).toMatchObject([{ name: 'Outer' }])
})

test('materializes a physical instance child without substituting a template child', () => {
  const physical = layer(4, 'INSTANCE', 2, { size, symbolData: { symbolID: guid(6) } })
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    physical,
    layer(5, 'TEXT', 4, { textData: { characters: 'physical' }, size }),
    layer(6, 'SYMBOL', 1, { size }),
    layer(7, 'TEXT', 6, { textData: { characters: 'template' }, size }),
    layer(8, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [
          { guidPath: { guids: [guid(4), guid(5)] }, textData: { characters: 'authored' } },
          { guidPath: { guids: [guid(4), guid(7)] }, textData: { characters: 'foreign' } }
        ]
      },
      derivedSymbolData: [
        { guidPath: { guids: [guid(4), guid(5)] }, textData: { characters: 'cached' } }
      ]
    })
  ])
  const [placed] = graph.getChildren(nodeIds.get('0:8') ?? '')
  expect(graph.getChildren(placed.id).map((child) => child.text)).toEqual(['authored'])
  expect(graph.getNode(nodeIds.get('0:5') ?? '')?.text).toBe('physical')
  expect(graph.getNode(nodeIds.get('0:7') ?? '')?.text).toBe('template')
  expect(diagnostics.some((note) => note.kind === 'instance-unmatched-path')).toBe(true)
})

test('cuts component cycles when materializing nested templates', () => {
  const doc = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'INSTANCE', 2, { size, symbolData: { symbolID: guid(2) } }),
    layer(4, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  ])
  expect(doc.graph.nodes.size).toBeLessThan(12)
  expect(doc.diagnostics.some((item) => item.kind === 'instance-component-cycle')).toBe(true)
})
