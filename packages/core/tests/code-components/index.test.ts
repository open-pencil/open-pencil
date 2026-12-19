import { expect, test } from 'bun:test'

import {
  createCodeInstance,
  type CodeComponentRender,
  setCodeInstanceLayers,
  withCodeInstanceProps
} from '@open-pencil/core/code-components'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import {
  codePropControls,
  detachCodeInstance,
  readCodeComponent,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'
import { generatedFrameOwner, layerResizes } from '@open-pencil/scene-graph/generated'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

const COMPONENT: CodeComponent = {
  framework: 'vue',
  filename: 'Card.vue',
  source: '<template><div class="card">{{ label }}</div></template>',
  props: { label: 'Hello' }
}

/** The props the component declares where it runs. */
const DECLARED = [
  { name: 'label', types: ['String'], required: true },
  { name: 'count', types: ['Number'], required: false, default: 3 },
  { name: 'primary', types: ['Boolean'], required: false, default: false },
  { name: 'items', types: ['Array'], required: false },
  { name: 'onPick', types: ['Function'], required: false }
]

/** What a component rendered: a card with a line of text, away from its page's corner. */
function rendered(label: string): CodeComponentRender {
  const graph = makeSceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('FRAME', page, { name: 'div', x: 8, y: 8, width: 200, height: 60 })
  graph.createNode('TEXT', card.id, {
    name: label,
    text: label,
    x: 16,
    y: 16,
    width: 80,
    height: 20
  })
  return { layers: graph, props: DECLARED }
}

function instanceWithLayers() {
  const graph = makeSceneGraph()
  const instance = createCodeInstance(graph, graph.getPages()[0].id, COMPONENT, { x: 40, y: 50 })
  setCodeInstanceLayers(graph, instance.id, rendered('Hello'))
  return { graph, id: instance.id }
}

test('a code instance is named by its file and keeps its component', () => {
  const { graph, id } = instanceWithLayers()
  const instance = graph.getNode(id)
  expect(instance?.name).toBe('Card')
  expect(instance && readCodeComponent(instance)).toEqual(COMPONENT)
})

test('a code instance takes the size and the layers of what its component rendered', () => {
  const { graph, id } = instanceWithLayers()
  const instance = graph.getNode(id)
  expect([instance?.x, instance?.y, instance?.width, instance?.height]).toEqual([40, 50, 200, 60])
  const [card] = graph.getChildren(id)
  expect([card.type, card.x, card.y, card.width]).toEqual(['FRAME', 0, 0, 200])
  expect(graph.getChildren(card.id).map((layer) => layer.text)).toEqual(['Hello'])
})

test('rendering again replaces the sublayers', () => {
  const { graph, id } = instanceWithLayers()
  const before = graph.getChildren(id).map((layer) => layer.id)
  setCodeInstanceLayers(graph, id, rendered('Changed'))
  const [card, ...rest] = graph.getChildren(id)
  expect(rest).toEqual([])
  expect(graph.getChildren(card.id).map((layer) => layer.text)).toEqual(['Changed'])
  for (const layerId of before) expect(graph.getNode(layerId)).toBeUndefined()
})

test('its sublayers belong to it and it does not resize by hand', () => {
  const { graph, id } = instanceWithLayers()
  const instance = graph.getNode(id)
  const [card] = graph.getChildren(id)
  expect(generatedFrameOwner(graph, card)?.id).toBe(id)
  expect(instance && layerResizes(instance)).toBe(false)
})

test('new props replace the old and keep the component', () => {
  const { graph, id } = instanceWithLayers()
  const instance = graph.getNode(id)
  if (!instance) throw new Error('the instance is gone')
  graph.updateNode(id, { pluginData: withCodeInstanceProps(instance, { label: 'Changed' }) })
  const updated = graph.getNode(id)
  expect(updated && readCodeComponent(updated)).toEqual({
    ...COMPONENT,
    props: { label: 'Changed' }
  })
})

test('a code instance saves to .fig as a frame with its layers and opens again as one', async () => {
  await initCodec()
  const { graph } = instanceWithLayers()
  const parsed = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
  const reopened = [...parsed.getAllNodes()].find((node) => node.type === 'COMPONENT_RENDER')
  if (!reopened) throw new Error('the code instance did not open as one')
  expect(readCodeComponent(reopened)).toEqual(COMPONENT)
  const [card] = parsed.getChildren(reopened.id)
  expect([card.type, card.width, card.height]).toEqual(['FRAME', 200, 60])
  expect(parsed.getChildren(card.id).map((layer) => layer.text)).toEqual(['Hello'])
})

test('a detached code instance is a plain frame that keeps its layers', () => {
  const { graph, id } = instanceWithLayers()
  detachCodeInstance(graph, id)
  const frame = graph.getNode(id)
  expect(frame?.type).toBe('FRAME')
  expect(frame && readCodeComponent(frame)).toBeNull()
  const [card] = graph.getChildren(id)
  expect(generatedFrameOwner(graph, card)).toBeUndefined()
  expect(graph.getChildren(card.id).map((layer) => layer.text)).toEqual(['Hello'])
})

test('its props are edited by the types the component declared, then any it sets besides', () => {
  const graph = makeSceneGraph()
  const page = graph.getPages()[0].id
  const instance = createCodeInstance(graph, page, {
    ...COMPONENT,
    props: { label: 'Hello', primary: true, extra: { nested: 1 } }
  })
  expect(codePropControls(instance)).toEqual([
    { name: 'label', kind: 'text', value: 'Hello', set: true, required: false },
    { name: 'primary', kind: 'toggle', value: true, set: true, required: false },
    { name: 'extra', kind: 'json', value: { nested: 1 }, set: true, required: false }
  ])

  setCodeInstanceLayers(graph, instance.id, rendered('Hello'))
  expect(codePropControls(getNodeOrThrow(graph, instance.id))).toEqual([
    { name: 'label', kind: 'text', value: 'Hello', set: true, required: true },
    { name: 'count', kind: 'number', value: 3, set: false, required: false },
    { name: 'primary', kind: 'toggle', value: true, set: true, required: false },
    { name: 'items', kind: 'json', value: undefined, set: false, required: false },
    { name: 'extra', kind: 'json', value: { nested: 1 }, set: true, required: false }
  ])
})
