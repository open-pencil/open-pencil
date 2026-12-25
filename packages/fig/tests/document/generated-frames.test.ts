import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'
import { generatedSlotPath } from '#fig/node-change/generated/records'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { connectorSublayers } from '@open-pencil/scene-graph/connectors'
import {
  shapeWithTextLabel,
  STICKY_COLORS,
  stickySublayers
} from '@open-pencil/scene-graph/generated'
import { copyLayerId, instanceScope } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const PAGE = guid(2)
const INTERNAL_PAGE = guid(3)
const COMPONENT = 10
const STICKY = 11
const SHAPE = 12
const CONNECTOR = 13
const TARGET = 14
const INSTANCE = 20

const solid = (color: SceneNode['fills'][number]['color']) => [
  { type: 'SOLID', color, opacity: 1, visible: true }
]

/** The page and internal page, and a component on `page` holding one of each generated frame. */
function componentRecords(page = PAGE): NodeChange[] {
  const under = (parent: typeof PAGE, position: string) => ({
    parentIndex: { guid: parent, position }
  })
  const inComponent = (position: string) => under(guid(COMPONENT), position)
  const text = (slot: number, characters: string, fontSize: number) => ({
    guidPath: generatedSlotPath(slot),
    fontSize,
    textData: { characters }
  })
  const paint = { guidPath: generatedSlotPath(0), fillPaints: solid(STICKY_COLORS.pink) }
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: PAGE, type: 'CANVAS', ...under(guid(1), 'a') },
    { guid: INTERNAL_PAGE, type: 'CANVAS', internalOnly: true, ...under(guid(1), 'b') },
    { guid: guid(COMPONENT), type: 'SYMBOL', size: { x: 600, y: 400 }, ...under(page, 'a') },
    {
      guid: guid(STICKY),
      type: 'STICKY',
      size: { x: 240, y: 240 },
      nodeGenerationData: { overrides: [paint, text(1, 'Note', 16), text(2, 'Ada', 12)] },
      ...inComponent('a')
    },
    {
      guid: guid(SHAPE),
      type: 'SHAPE_WITH_TEXT',
      shapeWithTextType: 'SQUARE',
      size: { x: 160, y: 160 },
      nodeGenerationData: { overrides: [paint, text(1, 'Shape', 16)] },
      ...inComponent('b')
    },
    {
      guid: guid(CONNECTOR),
      type: 'CONNECTOR',
      size: { x: 90, y: 90 },
      connectorLineStyle: 'STRAIGHT',
      connectorStart: { endpointNodeID: guid(TARGET), magnet: 'AUTO' },
      connectorEnd: { position: { x: 90, y: 90 }, magnet: 'NONE' },
      ...inComponent('c')
    },
    { guid: guid(TARGET), type: 'RECTANGLE', size: { x: 20, y: 20 }, ...inComponent('d') }
  ]
}

const instance = (symbolData: Record<string, unknown> = {}): NodeChange => ({
  guid: guid(INSTANCE),
  type: 'INSTANCE',
  size: { x: 600, y: 400 },
  parentIndex: { guid: PAGE, position: 'z' },
  symbolData: { symbolID: guid(COMPONENT), ...symbolData }
})

function read(records: NodeChange[]) {
  const { graph, sources } = materializeDocument(records)
  const own = (id: number) => expectDefined(graph.getNode(sources.get(`1:${id}`) ?? ''))
  const copy = (source: SceneNode) =>
    expectDefined(graph.getNode(copyLayerId(graph, instanceScope(own(INSTANCE)), source)))
  return { graph, own, copy }
}

/** What the generated frames show: a note, its author, and a shape's label. */
const texts = (graph: SceneGraph, sticky: SceneNode, shape: SceneNode) => {
  const note = expectDefined(stickySublayers(graph, sticky))
  return [note.body.text, note.author.text, expectDefined(shapeWithTextLabel(graph, shape)).text]
}

for (const [place, page] of [
  ['on a page', PAGE],
  ['on the internal page', INTERNAL_PAGE]
] as const) {
  test(`generated frames in a component ${place}, and their copies, keep their layers`, () => {
    const { graph, own, copy } = read([...componentRecords(page), instance()])
    const shown = ['Note', 'Ada', 'Shape']
    expect(texts(graph, own(STICKY), own(SHAPE))).toEqual(shown)
    expect(texts(graph, copy(own(STICKY)), copy(own(SHAPE)))).toEqual(shown)
    expect(own(STICKY).fills[0]?.color).toEqual(STICKY_COLORS.pink)
    expect(copy(own(STICKY)).fills[0]?.color).toEqual(STICKY_COLORS.pink)
    // Each copy is named after the layer it copies, so editing the component reaches it.
    const { body } = expectDefined(stickySublayers(graph, own(STICKY)))
    graph.updateNode(body.id, { text: 'Edited' })
    graph.syncInstances(own(COMPONENT).id)
    expect(copy(body).text).toBe('Edited')
  })
}

test('a connector in a component, and its copy, keep their line and what they join', () => {
  const { graph, own, copy } = read([...componentRecords(), instance()])
  for (const connector of [own(CONNECTOR), copy(own(CONNECTOR))]) {
    expect(connectorSublayers(graph, connector)).not.toBeNull()
    expect(connector.connectorLineType).toBe('STRAIGHT')
    expect(connector.connectorStart).toMatchObject({ nodeId: own(TARGET).id, magnet: 'AUTO' })
    expect(connector.connectorEnd).toMatchObject({ nodeId: null, position: { x: 90, y: 90 } })
  }
})

test('a copy keeps the colour its instance gives a sticky', () => {
  const symbolOverrides = [
    { guidPath: { guids: [guid(STICKY)] }, fillPaints: solid(STICKY_COLORS.blue) }
  ]
  const { graph, own, copy } = read([...componentRecords(), instance({ symbolOverrides })])
  expect(own(STICKY).fills[0]?.color).toEqual(STICKY_COLORS.pink)
  expect(copy(own(STICKY)).fills[0]?.color).toEqual(STICKY_COLORS.blue)
  expect(stickySublayers(graph, copy(own(STICKY)))?.body.text).toBe('Note')
})

test("a scaled instance scales its sticky's text and its connector's free end", () => {
  const { graph, own, copy } = read([...componentRecords(), instance({ uniformScaleFactor: 2 })])
  const sticky = copy(own(STICKY))
  expect(sticky.paddingLeft).toBe(own(STICKY).paddingLeft * 2)
  expect(stickySublayers(graph, sticky)?.body.fontSize).toBe(32)
  // A connector's free end is placed in the instance, so it scales as the layers around it do.
  expect(copy(own(CONNECTOR)).connectorEnd?.position).toEqual({ x: 180, y: 180 })
})
