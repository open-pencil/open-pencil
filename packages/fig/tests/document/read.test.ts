import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { planComponentConstruction } from '#fig/document/components'
import { materializeDocument, materializeFigArchive } from '#fig/document/materialize'
import { createDocumentReader } from '#fig/document/read'
import { indexRecords } from '#fig/instance-overrides/source-index'
import { savedStyleReference } from '#fig/node-change/style/detached'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

test('reads pages independently through one index with cross-page component expansion', () => {
  const changes: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT' },
    {
      guid: guid(2),
      type: 'CANVAS',
      name: 'Components',
      parentIndex: { guid: guid(1), position: 'b' }
    },
    {
      guid: guid(3),
      type: 'CANVAS',
      name: 'Design',
      parentIndex: { guid: guid(1), position: 'a' }
    },
    { guid: guid(4), type: 'SYMBOL', parentIndex: { guid: guid(2), position: 'a' } },
    {
      guid: guid(5),
      type: 'TEXT',
      parentIndex: { guid: guid(4), position: 'a' },
      textData: { characters: 'Label' }
    },
    {
      guid: guid(6),
      type: 'INSTANCE',
      parentIndex: { guid: guid(3), position: 'a' },
      symbolData: { symbolID: guid(4) }
    }
  ]
  const reader = createDocumentReader(changes)
  expect(reader.pages.map((page) => page.name)).toEqual(['Design', 'Components'])
  const page = reader.readPage('1:3')
  expect(page.children[0].mainComponentId).toBe('1:4')
  expect(page.children[0].children[0].properties.textData?.characters).toBe('Label')
  page.children[0].children[0].properties.opacity = 0.2
  expect(reader.readPage('1:3').children[0].children[0].properties.opacity).toBeUndefined()
  expect(reader.readPage('1:2').children[0].sourceId).toBe('1:4')
  const roots = [page, reader.readPage('1:2')]
  const reused = planComponentConstruction(
    roots,
    () => {
      throw new Error('Unexpected component re-expansion')
    },
    indexRecords(changes)
  )
  expect(reused[0].occurrence).toBe(roots[1].children[0])
  const plan = reader.planComponents([page, reader.readPage('1:2')])
  expect(
    plan.map(({ sourceId, parentSourceId, pageSourceId }) => ({
      sourceId,
      parentSourceId,
      pageSourceId
    }))
  ).toEqual([{ sourceId: '1:4', parentSourceId: '1:2', pageSourceId: '1:2' }])
  expect(reader.planComponents([page]).map((component) => component.sourceId)).toEqual(['1:4'])
  // A component an earlier pass built is neither read again nor planned.
  expect(reader.planComponents([page], {}, (id) => id === '1:4')).toEqual([])
  const { graph, sources } = materializeDocument(changes)
  expect(graph.getPages().map((node) => node.name)).toEqual(['Design', 'Components'])
  const componentId = sources.get('1:4')
  const instanceId = sources.get('1:6')
  if (!componentId || !instanceId) throw new Error('Missing assembled nodes')
  expect(graph.getNode(instanceId)?.componentId).toBe(componentId)
  expect(graph.getNode(componentId)?.parentId).toBe(sources.get('1:2'))
  expect([...graph.getAllNodes()].filter((node) => node.type === 'COMPONENT')).toHaveLength(1)
  expect(graph.getChildren(instanceId)[0].text).toBe('Label')
  const exportedSources = reader.sourceRecords
  const exportedText = exportedSources.find((node) => node.guid?.localID === 5)
  if (!exportedText?.textData) throw new Error('Missing copied text')
  exportedText.textData.characters = 'Mutated snapshot'
  expect(reader.readPage('1:3').children[0].children[0].properties.textData?.characters).toBe(
    'Label'
  )
  expect(() => reader.readPage('1:4')).toThrow('Unknown page')
})

// OpenPencil 0.16 saved NaN stroke weights from some `.pen` files; one NaN box hides every layer of
// its page from the renderer's spatial index. Figma's own NaN and Infinity values mean something.
test('reads a saved NaN or Infinity as a missing value, except where Figma saves one', async () => {
  const records: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT', phase: 'CREATED' },
    {
      guid: guid(2),
      type: 'CANVAS',
      phase: 'CREATED',
      parentIndex: { guid: guid(1), position: 'a' }
    },
    {
      guid: guid(3),
      type: 'FRAME',
      phase: 'CREATED',
      name: 'Card',
      parentIndex: { guid: guid(2), position: 'a' },
      size: { x: 40, y: 30 },
      strokePaints: [
        { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
      ],
      strokeWeight: Number.NaN,
      borderTopWeight: Number.POSITIVE_INFINITY,
      stackMode: 'HORIZONTAL',
      stackCounterSpacing: Number.NaN,
      maxSize: { value: { x: 200, y: Number.POSITIVE_INFINITY } },
      opacity: 0.5
    }
  ]
  const { graph } = materializeFigArchive(await figArchiveOf(records), {})
  const card = [...graph.nodes.values()].find((node) => node.name === 'Card')
  expect({
    width: card?.width,
    height: card?.height,
    strokeWeight: card?.strokeWeight,
    borderTopWeight: card?.borderTopWeight,
    counterAxisSpacing: card?.counterAxisSpacing,
    maxWidth: card?.maxWidth,
    maxHeight: card?.maxHeight,
    opacity: card?.opacity
  }).toEqual({
    width: 40,
    height: 30,
    strokeWeight: 1,
    borderTopWeight: 0,
    counterAxisSpacing: null,
    maxWidth: 200,
    maxHeight: null,
    opacity: 0.5
  })
  expect(card?.strokes.map((stroke) => stroke.weight)).toEqual([1])
})

test('reads an empty boolean group with NaN size and transform as a box of no size', async () => {
  const nanTransform = {
    m00: Number.NaN,
    m01: Number.NaN,
    m02: Number.NaN,
    m10: Number.NaN,
    m11: Number.NaN,
    m12: Number.NaN
  }
  const records: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT', phase: 'CREATED' },
    {
      guid: guid(2),
      type: 'CANVAS',
      phase: 'CREATED',
      parentIndex: { guid: guid(1), position: 'a' }
    },
    {
      guid: guid(3),
      type: 'SYMBOL',
      phase: 'CREATED',
      name: 'Badge',
      parentIndex: { guid: guid(2), position: 'a' },
      size: { x: 40, y: 30 },
      transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 20 }
    },
    {
      guid: guid(4),
      type: 'BOOLEAN_OPERATION',
      phase: 'CREATED',
      name: 'Empty',
      parentIndex: { guid: guid(3), position: 'a' },
      size: { x: Number.NaN, y: Number.NaN },
      transform: nanTransform
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      phase: 'CREATED',
      name: 'Badge copy',
      parentIndex: { guid: guid(2), position: 'b' },
      size: { x: 40, y: 30 },
      transform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 20 },
      symbolData: { symbolID: guid(3) }
    }
  ]
  const { graph } = materializeFigArchive(await figArchiveOf(records), {})
  const empties = [...graph.nodes.values()].filter((node) => node.name === 'Empty')
  expect(empties).toHaveLength(2)
  for (const empty of empties) {
    expect({
      x: empty.x,
      y: empty.y,
      width: empty.width,
      height: empty.height,
      rotation: empty.rotation
    }).toEqual({ x: 0, y: 0, width: 0, height: 0, rotation: 0 })
  }
})

test('keeps the finite position of a layer whose transform has a NaN rotation', async () => {
  const records: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT', phase: 'CREATED' },
    {
      guid: guid(2),
      type: 'CANVAS',
      phase: 'CREATED',
      parentIndex: { guid: guid(1), position: 'a' }
    },
    {
      guid: guid(3),
      type: 'RECTANGLE',
      phase: 'CREATED',
      name: 'Tilted',
      parentIndex: { guid: guid(2), position: 'a' },
      size: { x: 40, y: 30 },
      transform: { m00: Number.NaN, m01: Number.NaN, m02: 70, m10: Number.NaN, m11: 1, m12: 80 }
    }
  ]
  const { graph } = materializeFigArchive(await figArchiveOf(records), {})
  const tilted = expectDefined(
    [...graph.nodes.values()].find((node) => node.name === 'Tilted'),
    'tilted layer'
  )
  expect({
    x: tilted.x,
    y: tilted.y,
    width: tilted.width,
    height: tilted.height,
    rotation: tilted.rotation
  }).toEqual({ x: 70, y: 80, width: 40, height: 30, rotation: 0 })
})

test('copies the deleted style a record was detached from with the source records', () => {
  const records: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT', phase: 'CREATED' },
    { guid: guid(2), type: 'CANVAS', name: 'Page', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: guid(3),
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: guid(1), position: '"' }
    },
    {
      guid: guid(4),
      type: 'RECTANGLE',
      name: 'Shadow',
      styleType: 'EFFECT',
      isSoftDeleted: true,
      parentIndex: { guid: guid(3), position: '!' },
      effects: [{ type: 'DROP_SHADOW', visible: true, radius: 4 }]
    },
    {
      guid: guid(5),
      type: 'RECTANGLE',
      parentIndex: { guid: guid(2), position: '!' },
      styleIdForEffect: { guid: guid(4) }
    }
  ] as NodeChange[]
  const copy = expectDefined(
    createDocumentReader(records).sourceRecords.find((record) => record.guid?.localID === 5),
    'copied layer'
  )
  expect(copy.styleIdForEffect).toBeUndefined()
  expect(savedStyleReference(copy, 'styleIdForEffect')).toEqual({ guid: guid(4) })
})
