import { expect, test } from 'bun:test'

import { interpretComponent, interpretInstance } from '#fig/instance-overrides/interpret'
import { materializeInstance } from '#fig/instance-overrides/materialize-instance'
import type { MissingComponentDiagnostic } from '#fig/instance-overrides/occurrence/types'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import fixture from './fixtures/accordion-source-closure.json'

function setup() {
  const occurrence = interpretInstance(fixture as NodeChange[], '7:283', {
    onUnresolvedProperty: (diagnostic) => {
      expect(diagnostic.reason).toBe('missing-target')
    }
  })
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const components = new Map<string, string>()
  function visit(node: typeof occurrence): void {
    if (node.mainComponentId && !components.has(node.mainComponentId)) {
      components.set(node.mainComponentId, graph.createNode('COMPONENT', page.id).id)
    }
    node.children.forEach(visit)
  }
  visit(occurrence)
  return { occurrence, graph, page, components }
}

test('materializes separate occurrence nodes with direct component identities and resolved text', () => {
  const { occurrence, graph, page, components } = setup()
  const result = materializeInstance(graph, page.id, occurrence, components)
  expect(result.root.type).toBe('INSTANCE')
  expect(result.root.componentId).toBe(expectDefined(components.get('7:186')))
  const labels = [...result.nodes].filter(([source]) => source.sourceId === '4:483')
  expect(labels).toHaveLength(2)
  expect(labels.map(([, node]) => node.text)).toEqual(['Is it styled?', 'Is it animated?'])
  expect(labels[0][1].id).not.toBe(labels[1][1].id)
  expect(graph.getChildren(result.root.id).map((node) => node.componentId)).toEqual([
    expectDefined(components.get('7:251')),
    expectDefined(components.get('7:156')),
    expectDefined(components.get('7:156'))
  ])
  for (const node of result.nodes.values()) expect(node.source.id).toBeNull()
})

test('materialized occurrences keep the order keys Figma saved', () => {
  const { occurrence, graph, page, components } = setup()
  const result = materializeInstance(graph, page.id, occurrence, components)
  for (const [source, node] of result.nodes) {
    expect(node.source.orderKey).toBe(source.properties.parentIndex?.position ?? null)
  }
  expect(result.root.source.orderKey).not.toBeNull()
})

test('materialization does not share editable paint payloads with interpreted occurrences', () => {
  const { occurrence, graph, page, components } = setup()
  occurrence.properties.fillPaints = [
    {
      type: 'SOLID',
      color: { r: 1, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
  ]
  const before = structuredClone(occurrence)
  const first = materializeInstance(graph, page.id, occurrence, components)
  const second = materializeInstance(graph, page.id, occurrence, components)
  const fill = first.root.fills[0]
  if (!fill?.color) throw new Error('Missing materialized fill')
  fill.color.r = 0
  expect(second.root.fills[0].color?.r).toBe(1)
  expect(occurrence).toEqual(before)
})

test('rejects an invalid late descendant without creating a partial tree', () => {
  const { occurrence, graph, page, components } = setup()
  occurrence.children[2].properties.type = 'DOCUMENT'
  const count = graph.nodes.size
  expect(() => materializeInstance(graph, page.id, occurrence, components)).toThrow(
    'Cannot materialize DOCUMENT'
  )
  expect(graph.nodes.size).toBe(count)
})

test('rejects cyclic occurrence input before mutating the destination', () => {
  const { occurrence, graph, page, components } = setup()
  occurrence.children.push(occurrence)
  const count = graph.nodes.size
  expect(() => materializeInstance(graph, page.id, occurrence, components)).toThrow(
    'Repeated or cyclic'
  )
  expect(graph.nodes.size).toBe(count)
})

test('rejects missing components before creating occurrence nodes', () => {
  const { occurrence, graph, page } = setup()
  const count = graph.nodes.size
  expect(() => materializeInstance(graph, page.id, occurrence, new Map())).toThrow(
    'Missing materialized component'
  )
  expect(graph.nodes.size).toBe(count)
})

// Figma keeps an instance whose main component was deleted, with its saved reference.
test('an instance of a deleted component stays a childless instance when acknowledged', () => {
  const changes = [
    { guid: guid(1, 4), type: 'SYMBOL' },
    {
      guid: guid(2, 4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(1, 4), position: '!' },
      name: 'Orphan',
      size: { x: 10, y: 10 },
      symbolData: {
        symbolID: guid(9, 4),
        symbolOverrides: [{ guidPath: { guids: [guid(8, 4)] }, opacity: 0.5 }]
      }
    }
  ] as NodeChange[]
  expect(() => interpretComponent(changes, '4:1')).toThrow('Missing source node 4:9')
  const missing: MissingComponentDiagnostic[] = []
  const component = interpretComponent(changes, '4:1', {
    onMissingComponent: (diagnostic) => missing.push(diagnostic)
  })
  expect(missing).toEqual([{ ownerId: '4:2', componentId: '4:9' }])
  const orphan = component.children[0]
  expect(orphan.mainComponentId).toBeNull()
  expect(orphan.children).toEqual([])
  expect(orphan.properties.symbolData?.symbolID).toEqual(guid(9, 4))
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const materialized = materializeInstance(graph, page.id, component, new Map())
  const node = graph.getChildren(materialized.root.id)[0]
  expect(node.type).toBe('INSTANCE')
  expect(node.componentId).toBeNull()
  expect(node.childIds).toEqual([])
})

test('a layer keeps as its saved layout only the bounds its instance saved for it', () => {
  const changes: NodeChange[] = [
    { guid: guid(1), type: 'SYMBOL' },
    {
      guid: guid(2),
      type: 'FRAME',
      parentIndex: { guid: guid(1), position: '!' },
      size: { x: 20, y: 20 },
      transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 10 }
    },
    {
      guid: guid(3),
      type: 'FRAME',
      parentIndex: { guid: guid(1), position: '"' },
      size: { x: 20, y: 20 },
      transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 10 }
    },
    {
      guid: guid(4),
      type: 'RECTANGLE',
      parentIndex: { guid: guid(1), position: '#' },
      size: { x: 20, y: 20 }
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      symbolData: { symbolID: guid(1) },
      derivedSymbolData: [
        { guidPath: { guids: [guid(2)] }, size: { x: 30, y: 20 } },
        {
          guidPath: { guids: [guid(3)] },
          transform: { m00: 1, m01: 0, m02: 50, m10: 0, m11: 1, m12: 10 }
        }
      ]
    }
  ]
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id)
  const occurrence = interpretInstance(changes, '1:5', { derivedBounds: true })
  const { root } = materializeInstance(graph, page.id, occurrence, new Map([['1:1', component.id]]))
  const layouts = graph.getChildren(root.id).map((layer) => layer.derivedLayout)
  expect(layouts).toEqual([{ width: 30, height: 20 }, { x: 50, y: 10 }, null])
})

test('a swapped layer sized by its owner keeps no saved layout from the record it replaces', () => {
  const changes = [
    { guid: guid(1), type: 'SYMBOL', size: { x: 60, y: 60 } },
    { guid: guid(2), type: 'SYMBOL', size: { x: 64, y: 64 } },
    { guid: guid(3), type: 'SYMBOL', size: { x: 64, y: 64 } },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(3), position: '!' },
      symbolData: { symbolID: guid(1) },
      size: { x: 60, y: 60 },
      transform: { m00: 1, m01: 0, m02: 2, m10: 0, m11: 1, m12: 2 }
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      size: { x: 64, y: 64 },
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [
          { guidPath: { guids: [guid(4)] }, overriddenSymbolID: guid(2), size: { x: 64, y: 64 } }
        ]
      }
    }
  ] as NodeChange[]
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const components = new Map(
    ['1:1', '1:2', '1:3'].map((id) => [id, graph.createNode('COMPONENT', page.id).id])
  )
  const occurrence = interpretInstance(changes, '1:5', { derivedBounds: true })
  const { root } = materializeInstance(graph, page.id, occurrence, components)
  const swapped = expectDefined(graph.getChildren(root.id)[0])
  expect({ width: swapped.width, layout: swapped.derivedLayout }).toEqual({
    width: 64,
    layout: null
  })
})

test('a text sized by its owner keeps no saved size from the text data it replaces', () => {
  const changes = [
    { guid: guid(1), type: 'SYMBOL', size: { x: 60, y: 20 } },
    {
      guid: guid(2),
      type: 'TEXT',
      parentIndex: { guid: guid(1), position: '!' },
      size: { x: 60, y: 20 },
      textData: { characters: 'abc' },
      transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    },
    { guid: guid(3), type: 'SYMBOL', size: { x: 200, y: 20 } },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(3), position: '!' },
      symbolData: { symbolID: guid(1) },
      size: { x: 60, y: 20 },
      transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
      derivedSymbolData: [
        {
          guidPath: { guids: [guid(2)] },
          size: { x: 60, y: 20 },
          derivedTextData: { layoutSize: { x: 60, y: 20 } }
        }
      ]
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      size: { x: 200, y: 20 },
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(4), guid(2)] }, size: { x: 100, y: 20 } }]
      }
    }
  ] as NodeChange[]
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const components = new Map(
    ['1:1', '1:3'].map((id) => [id, graph.createNode('COMPONENT', page.id).id])
  )
  const occurrence = interpretInstance(changes, '1:5', { derivedBounds: true })
  materializeInstance(graph, page.id, occurrence, components)
  const text = expectDefined([...graph.getAllNodes()].find((node) => node.type === 'TEXT'))
  expect({ width: text.width, saved: text.derivedLayout?.width }).toEqual({
    width: 100,
    saved: undefined
  })
})
