import { expect, test } from 'bun:test'

import { derivedSymbolDataOf, type DerivedSymbolOverride } from '#fig/instance-overrides/types'
import {
  computeExportTransform,
  EMPTY_EXPORT_RUNTIME,
  FigBlobTable,
  mapToFigmaType,
  sceneNodeToKiwi,
  sceneNodeToKiwiWithContext,
  type SceneNodeToKiwiContext
} from '#fig/node-change/index'
import {
  forEachExportedOverride,
  snapshotInstanceGeometry
} from '#fig/node-change/instance/geometry'
import { noop } from 'es-toolkit/function'

import { materializeDocument } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { stringToGuid, UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a custom text writer receives the export context for instance glyphs', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page)
  graph.createNode('TEXT', component.id, { text: 'A' })
  const owner = expectDefined(graph.createInstance(component.id, page))
  const copy = graph.getChildren(owner.id)[0]
  graph.updateNode(copy.id, {
    text: 'B',
    derivedTextGlyphs: [{ x: 0, y: 12, fontSize: 16, commandsBlob: new Uint8Array([0]) }]
  })
  const blobs = new FigBlobTable()
  const fontDigestMap = new Map<string, Uint8Array>()
  const context: SceneNodeToKiwiContext = {
    graph,
    blobs,
    fontDigestMap,
    propertyIdToGuid: new Map(),
    propertyCopyGuids: new Map(),
    gridTrackIds: new Map(),
    gridLayout: (frame) => EMPTY_EXPORT_RUNTIME.gridLayout(graph, frame),
    componentPropertyDefinitionsById: new Map(),
    fractionalPosition: () => '!',
    mapToFigmaType,
    fillToKiwiPaint: () => ({ type: 'SOLID' }),
    safeColor: (color) => color,
    computeExportTransform,
    serializeCornerRadii: noop,
    serializeLayoutProps: noop,
    serializeGeometry: noop,
    serializeVariableBindings: noop,
    sceneNodeToKiwi: sceneNodeToKiwiWithContext,
    serializeTextProps(node, record, source, digests, table) {
      expect(node.text).toBe('B')
      expect(source).toBe(graph)
      expect(digests).toBe(fontDigestMap)
      expect(table).toBe(blobs)
      record.derivedTextData = { layoutSize: { x: 42, y: 16 } }
    }
  }
  const save = () => sceneNodeToKiwiWithContext(owner, UNSET_GUID, 0, { value: 10 }, context)[0]
  const saved = save()
  expect(saved.derivedSymbolData).toMatchObject([
    { derivedTextData: { layoutSize: { x: 42, y: 16 } } }
  ])
  owner.source.fig.derivedSymbolData = [...derivedSymbolDataOf(saved)]
  for (const text of ['C', '']) {
    graph.updateNode(copy.id, { text })
    expect(derivedSymbolDataOf(save()).map((entry) => 'derivedTextData' in entry)).toEqual([false])
  }
})

function fixture() {
  const graph = new SceneGraph()
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id)
  const source = graph.createNode('RECTANGLE', component.id, { width: 10, height: 20 })
  const owner = expectDefined(graph.createInstance(component.id, graph.getPages()[0].id))
  return { graph, source, owner }
}

test('geometry snapshots merge retained fields without authoring claims or mutating retained data', () => {
  const { graph, source, owner } = fixture()
  const guidPath = { guids: [stringToGuid(source.id)] }
  const retained: DerivedSymbolOverride[] = [
    { guidPath, fontSize: 12 },
    { guidPath, size: { x: 1, y: 1 } },
    { fontSize: 24 }
  ]
  const before = structuredClone(retained)
  const result = snapshotInstanceGeometry(graph, owner, stringToGuid, retained, (node) => ({
    size: { x: node.width, y: node.height }
  }))
  expect(result).toEqual([{ fontSize: 24 }, { guidPath, fontSize: 12, size: { x: 10, y: 20 } }])
  expect(retained).toEqual(before)
  expect(owner.instanceOverrides.self.size).toBe(0)
})

// Figma saves layers that have no override key with the unset GUID, so many siblings share it.
test('layers saved with the unset override key keep distinct geometry addresses', () => {
  const at = (localID: number) => ({ sessionID: 1, localID })
  const transform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  const { graph } = materializeDocument([
    { guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT', name: 'Document', phase: 'CREATED' },
    {
      guid: { sessionID: 0, localID: 1 },
      parentIndex: { guid: { sessionID: 0, localID: 0 }, position: '!' },
      type: 'CANVAS',
      name: 'Page',
      phase: 'CREATED'
    },
    {
      guid: at(1),
      parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '!' },
      type: 'SYMBOL',
      name: 'Card',
      phase: 'CREATED',
      size: { x: 100, y: 40 },
      transform
    },
    ...['Title', 'Body'].map((name, index) => ({
      guid: at(2 + index),
      overrideKey: { ...UNSET_GUID },
      parentIndex: { guid: at(1), position: index === 0 ? '!' : '"' },
      type: 'ROUNDED_RECTANGLE',
      name,
      phase: 'CREATED',
      size: { x: 100, y: 20 },
      transform: { ...transform, m12: index * 20 }
    })),
    {
      guid: at(4),
      parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '"' },
      type: 'INSTANCE',
      name: 'Card use',
      phase: 'CREATED',
      size: { x: 100, y: 40 },
      transform,
      symbolData: { symbolID: at(1) }
    }
  ] as NodeChange[])
  const page = graph.getPages()[0]
  const instance = expectDefined(
    graph.getChildren(page.id).find((node) => node.type === 'INSTANCE')
  )
  expect(graph.getChildren(instance.id).map((node) => node.overrideKey)).toEqual([null, null])

  const [change] = sceneNodeToKiwi(
    instance,
    { sessionID: 0, localID: 1 },
    1,
    { value: 10 },
    graph,
    new FigBlobTable()
  )
  const derived = (change.derivedSymbolData ?? []) as DerivedSymbolOverride[]
  const paths = derived.map((entry) => JSON.stringify(entry.guidPath?.guids))
  expect(paths).toHaveLength(2)
  expect(new Set(paths).size).toBe(2)
})

test('an outline neither an instance layer nor its component has does not survive from the opened file', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id, { width: 20, height: 20 })
  graph.createNode('RECTANGLE', component.id, { width: 20, height: 20 })
  const instance = expectDefined(graph.createInstance(component.id, page.id))
  const derived = () => {
    const [change] = sceneNodeToKiwi(
      instance,
      { sessionID: 0, localID: 1 },
      1,
      { value: 10 },
      graph,
      new FigBlobTable()
    )
    return (change.derivedSymbolData ?? []) as DerivedSymbolOverride[]
  }
  const [entry] = derived()
  // The file saved an outline for the layer, which an edit has since cleared.
  instance.source.fig.derivedSymbolData = [
    {
      guidPath: entry.guidPath,
      fillGeometry: [
        { windingRule: 'NONZERO', commandsBlob: { __openPencilFigmaBlob: new Uint8Array([0]) } }
      ]
    }
  ]

  expect(derived().map((saved) => 'fillGeometry' in saved)).toEqual([false])
})

test('an instance placed in owned slot content declares its own overrides', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const icon = graph.createNode('COMPONENT', page, { name: 'Icon' })
  const panel = graph.createNode('COMPONENT', page, {
    name: 'Panel',
    componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  graph.createNode('FRAME', panel.id, {
    name: 'Body',
    componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
  })
  const instance = expectDefined(graph.createInstance(panel.id, page))
  const slot = graph.getChildren(instance.id)[0]
  graph.updateNode(instance.id, { componentPropertyAssignments: { body: '' } })
  const placed = expectDefined(graph.createInstance(icon.id, slot.id))
  graph.updateNode(placed.id, { opacity: 0.5 })
  recordInstanceOverride(graph, placed.id, ['opacity'])

  const declared: string[] = []
  forEachExportedOverride(graph, placed, (target, field) => declared.push(`${target.id}:${field}`))

  expect(declared).toEqual([`${placed.id}:opacity`])
})
