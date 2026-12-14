import { expect, test } from 'bun:test'

import { assignedValues } from '#pixso/scene/assigned-values.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import { SceneGraph } from '@open-pencil/scene-graph'

function visibilityPreview() {
  const graph = new SceneGraph()
  const page = graph.addPage('Page')
  const flow = { layoutMode: 'HORIZONTAL', primaryAxisSizing: 'HUG', height: 10 } as const
  const base = graph.createNode('COMPONENT', page.id, { ...flow, width: 20, paddingRight: 10 })
  const node = graph.createNode('FRAME', page.id, { ...flow, width: 10, paddingRight: 10 })
  const source = graph.createNode('RECTANGLE', base.id, { width: 10, height: 10 })
  const copy = graph.createNode('RECTANGLE', node.id, { width: 10, height: 10, visible: false })
  const g = (localID: number) => ({ sessionID: 1, localID })
  const bool = (boolValue: boolean) => ({
    value: { boolValue },
    varValue: { dataType: 'BOOLEAN', resolvedDataType: 'BOOLEAN', value: { boolValue } }
  })
  const flag = bool(true)
  const master: PixsoLayer = {
    id: '1:1',
    parent: undefined,
    position: '',
    kind: 'SYMBOL',
    raw: {
      guid: g(1),
      type: 'SYMBOL',
      name: 'Template',
      size: { x: 20, y: 10 },
      componentPropDef: [
        {
          id: g(4),
          name: 'Show box',
          type: 'BOOL',
          initialValue: flag.value,
          varValue: flag.varValue
        }
      ]
    }
  }
  const child: PixsoLayer = {
    id: '1:2',
    parent: master.id,
    position: '',
    kind: 'RECTANGLE',
    raw: {
      guid: g(2),
      size: { x: 10, y: 10 },
      componentPropRef: [{ defID: g(4), componentPropNodeField: 'VISIBLE' }]
    }
  }
  const cache = {
    guidPath: { guids: [g(2)] },
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  }
  const layer: PixsoLayer = {
    id: '1:3',
    parent: undefined,
    position: '',
    kind: 'INSTANCE',
    raw: {
      guid: g(3),
      type: 'INSTANCE',
      name: 'Placed',
      size: { x: 10, y: 10 },
      symbolData: {
        symbolID: g(1),
        symbolOverrides: [{ guidPath: { guids: [g(1)] }, name: 'Placed' }]
      },
      componentPropAssignment: [{ defID: g(4), ...bool(false) }],
      derivedSymbolData: [cache]
    }
  }
  const ctx = {
    graph,
    layers: new Map([
      [master.id, master],
      [child.id, child],
      [layer.id, layer]
    ]),
    nodeIds: new Map([
      [master.id, base.id],
      [child.id, source.id],
      [layer.id, node.id]
    ]),
    children: new Map([[master.id, [child]]]),
    replacedPaints: new Set<string>()
  }
  return { ctx, layer, node, source, copy, base, cache }
}

test('proposes links for a literal visibility change in a saved HUG flow, without editing the graph', () => {
  const { ctx, layer, node, base, source, copy } = visibilityPreview()
  const edits = assignedValues(ctx, layer, node, 1)
  expect(edits?.get(node.id)).toMatchObject({
    type: 'INSTANCE',
    componentId: base.id,
    componentPropertyAssignments: { 'pixso:1:1:1:4': 'false' }
  })
  expect(edits?.get(copy.id)).toMatchObject({ componentId: source.id })
  expect(ctx.graph.getNode(node.id)?.type).toBe('FRAME')
  expect(ctx.graph.getNode(base.id)?.componentPropertyDefinitions).toEqual([])
})

test('does not link a hidden child moved outside the saved HUG flow', () => {
  const { ctx, layer, node, copy, cache } = visibilityPreview()
  cache.transform.m02 = 1
  ctx.graph.updateNode(copy.id, { x: 1 })
  expect(assignedValues(ctx, layer, node, 1)).toBeUndefined()
})
