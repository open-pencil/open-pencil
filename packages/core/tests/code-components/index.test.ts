import { expect, test } from 'bun:test'

import { editingWorldFixture } from '#core-tests/editor/text/helpers'

import {
  createDefaultEditorState,
  createEditor,
  InspectedLayerError,
  resolveEditorProfile
} from '@open-pencil/core'
import {
  type CodeComponentRender,
  installCodeComponentRenderer,
  renderCodeInstance,
  setCodeInstanceLayers
} from '@open-pencil/core/code-components'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import {
  codeComponentKey,
  codeInstanceDrawsNothing,
  createCodeInstance,
  withCodeComponent,
  codePropControls,
  codeComponentName,
  projectCodeComponent,
  codeSourceLayers,
  withCodeSource,
  codeSlotBoxes,
  codeSlotPlaceholderId,
  codeSlotRows,
  isCodeInstanceStale,
  withCodeSlot,
  detachCodeInstance,
  readCodeComponent,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'
import { generatedFrameOwner, layerResizes } from '@open-pencil/scene-graph/generated'
import { createDeferred } from '@open-pencil/std/async'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

const COMPONENT: CodeComponent = {
  framework: 'vue',
  filename: 'Card.vue',
  source: '<template><div class="card">{{ label }}</div></template>',
  props: { label: 'Hello' }
}

const editingWorld = editingWorldFixture()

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
  graph.updateNode(id, {
    pluginData: withCodeComponent(instance, { ...COMPONENT, props: { label: 'Changed' } })
  })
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

test('a code instance opened from .fig and detached stays a plain frame when saved again', async () => {
  await initCodec()
  const { graph } = instanceWithLayers()
  const parsed = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
  const opened = [...parsed.getAllNodes()].find((node) => node.type === 'COMPONENT_RENDER')
  if (!opened) throw new Error('the code instance did not open as one')

  detachCodeInstance(parsed, opened.id)
  const saved = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(parsed)))

  expect([...saved.getAllNodes()].some((node) => node.type === 'COMPONENT_RENDER')).toBe(false)
})

test('a render of what an instance no longer has is dropped, and one of other slot content leaves it stale', async () => {
  const graph = makeSceneGraph()
  const instance = createCodeInstance(graph, graph.getPages()[0].id, COMPONENT)
  const asked = createDeferred<CodeComponentRender>()
  const uninstall = installCodeComponentRenderer(() => asked.promise)
  try {
    const drawing = renderCodeInstance(graph, instance.id)
    graph.updateNode(instance.id, {
      pluginData: withCodeComponent(instance, { ...COMPONENT, props: { label: 'Later' } })
    })
    asked.resolve(rendered('Hello'))

    expect(await drawing).toBe(false)
    expect(graph.getChildren(instance.id)).toEqual([])
    expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, instance.id))).toBe(true)
  } finally {
    uninstall()
  }

  setCodeInstanceLayers(graph, instance.id, rendered('Hello'), codeComponentKey(COMPONENT))
  expect(graph.getChildren(instance.id)).toHaveLength(1)
  expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, instance.id))).toBe(true)
})

test('a slot whose name a layer cannot keep is left out of what the component declared', () => {
  const { graph, id } = instanceWithLayers()
  setCodeInstanceLayers(graph, id, { ...rendered('Hello'), slots: ['footer', 'x'.repeat(65)] })
  const instance = getNodeOrThrow(graph, id)
  expect(codeSlotRows(graph, instance).map((row) => row.slot)).toEqual(['footer'])
  expect(codePropControls(instance).length).toBeGreaterThan(0)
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

test('a prop whose type names its values is picked from them, whatever it is set to', () => {
  const graph = makeSceneGraph()
  const instance = createCodeInstance(graph, graph.getPages()[0].id, {
    ...COMPONENT,
    props: { size: 'lg' }
  })
  const options = ['sm', 'lg']
  setCodeInstanceLayers(graph, instance.id, {
    ...rendered('Hello'),
    props: [
      { name: 'size', types: ['String'], required: false, options },
      { name: 'tone', types: ['String'], required: false, options: [], default: 'plain' }
    ]
  })

  expect(codePropControls(getNodeOrThrow(graph, instance.id))).toEqual([
    { name: 'size', kind: 'select', value: 'lg', set: true, required: false, options },
    { name: 'tone', kind: 'text', value: 'plain', set: false, required: false, options: [] }
  ])
})

test('a prop is shown as its component says, and a colour is picked while it holds text', () => {
  const graph = makeSceneGraph()
  const instance = createCodeInstance(graph, graph.getPages()[0].id, {
    ...COMPONENT,
    props: { tint: 4 }
  })
  setCodeInstanceLayers(graph, instance.id, {
    ...rendered('Hello'),
    props: [
      {
        name: 'accent',
        types: ['String'],
        required: false,
        default: '#0090ff',
        control: 'color',
        label: 'Accent colour',
        description: 'The colour of the border'
      },
      { name: 'tint', types: [], required: false, control: 'color' },
      { name: 'gap', types: ['Number'], required: false, min: 0, max: 64, step: 4, unit: 'px' }
    ]
  })

  expect(codePropControls(getNodeOrThrow(graph, instance.id))).toEqual([
    {
      name: 'accent',
      kind: 'color',
      value: '#0090ff',
      set: false,
      required: false,
      label: 'Accent colour',
      description: 'The colour of the border'
    },
    { name: 'tint', kind: 'number', value: 4, set: true, required: false },
    {
      name: 'gap',
      kind: 'number',
      value: undefined,
      set: false,
      required: false,
      min: 0,
      max: 64,
      step: 4,
      unit: 'px'
    }
  ])
})

/** What a card rendered with `slotLayerId`'s stand-in inside it, below its title. */
function renderedWithSlot(slotLayerId: string): CodeComponentRender {
  const render = rendered('Hello')
  const graph = render.layers
  const [card] = graph.getChildren(graph.getPages()[0].id)
  graph.createNode('FRAME', card.id, {
    name: codeSlotPlaceholderId(slotLayerId),
    x: 16,
    y: 44,
    width: 120,
    height: 32
  })
  return render
}

test('slot content is a layer of its own, which a render places and keeps', () => {
  const graph = makeSceneGraph()
  const page = graph.getPages()[0].id
  const instance = createCodeInstance(graph, page, COMPONENT)
  setCodeInstanceLayers(graph, instance.id, rendered('Hello'))
  const badge = graph.createNode('FRAME', instance.id, { name: 'Badge', width: 120, height: 32 })
  graph.updateNode(badge.id, { pluginData: withCodeSlot(badge, 'default') })
  graph.createNode('TEXT', badge.id, { name: 'New', text: 'New', width: 30, height: 16 })

  expect(generatedFrameOwner(graph, getNodeOrThrow(graph, badge.id))).toBeUndefined()
  expect(codeSlotBoxes(graph, instance.id)).toEqual([
    { id: badge.id, slot: 'default', width: 120, height: 32 }
  ])
  expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, instance.id))).toBe(true)

  setCodeInstanceLayers(graph, instance.id, renderedWithSlot(badge.id))
  const children = graph.getChildren(instance.id)
  // The rendered card, then the slot layer above it, where its stand-in was in the card.
  expect(children.map((child) => child.name)).toEqual(['div', 'Badge'])
  expect(children[1]).toMatchObject({ id: badge.id, x: 16, y: 44 })
  expect(graph.getChildren(badge.id).map((child) => child.text)).toEqual(['New'])
  // The stand-in stays in the card as an empty box, which holds the slot's room in its layout.
  expect(graph.getChildren(children[0].id).map((child) => child.name)).toEqual([
    'Hello',
    codeSlotPlaceholderId(badge.id)
  ])
  expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, instance.id))).toBe(false)

  graph.updateNode(badge.id, { width: 160 })
  expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, instance.id))).toBe(true)
})

test('its slots are those its source declared, then any other its layers are content of', () => {
  const graph = makeSceneGraph()
  const page = graph.getPages()[0].id
  const instance = createCodeInstance(graph, page, COMPONENT)
  expect(codeSlotRows(graph, getNodeOrThrow(graph, instance.id))).toEqual([])

  const extra = graph.createNode('FRAME', instance.id, { name: 'Extra', width: 10, height: 10 })
  graph.updateNode(extra.id, { pluginData: withCodeSlot(extra, 'aside') })
  setCodeInstanceLayers(graph, instance.id, { ...rendered('Hello'), slots: ['default', 'footer'] })
  expect(codeSlotRows(graph, getNodeOrThrow(graph, instance.id))).toEqual([
    { slot: 'default', layerIds: [] },
    { slot: 'footer', layerIds: [] },
    { slot: 'aside', layerIds: [extra.id] }
  ])

  // A React component's children are its default slot, which its source does not name.
  const react = createCodeInstance(graph, page, {
    framework: 'react',
    filename: 'Card.jsx',
    source: 'export default () => null',
    props: {}
  })
  expect(codeSlotRows(graph, getNodeOrThrow(graph, react.id))).toEqual([
    { slot: 'default', layerIds: [] }
  ])
})

/** An editor on a code instance whose card and text say where their source writes them. */
function editorWithRender() {
  const { graph, id } = instanceWithLayers()
  const card = graph.getChildren(id)[0]
  const text = graph.getChildren(card.id)[0]
  graph.updateNode(card.id, { pluginData: withCodeSource(card, '1:11') })
  graph.updateNode(text.id, { pluginData: withCodeSource(text, '3:5') })
  const editor = createEditor({ graph })
  return { editor, id, card, text }
}

test('a rendered layer is selected to be read, and nothing changes while it is', () => {
  const { editor, id, card, text } = editorWithRender()

  editor.select([text.id])
  expect([...editor.state.selectedIds]).toEqual([text.id])
  expect(resolveEditorProfile(editor.state).layerEdits).toBe('none')
  expect(() => editor.updateNode(text.id, { x: 99 })).toThrow(InspectedLayerError)
  expect(() => editor.deleteSelected()).toThrow(InspectedLayerError)
  expect(getNodeOrThrow(editor.graph, text.id).x).toBe(16)

  // A tool that draws lets go of the layer, so what it draws is not refused.
  editor.setTool('HAND')
  expect(editor.state.inspecting).toBe(true)
  editor.setTool('FRAME')
  expect(editor.state.selectedIds.size).toBe(0)
  expect(() => editor.createShape('FRAME', 400, 400, 50, 50)).not.toThrow()
  editor.setTool('SELECT')

  // A tool the editor does not offer is not picked, and leaves the layer selected.
  editor.select([text.id])
  editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
  editor.setTool('FRAME')
  expect([...editor.state.selectedIds]).toEqual([text.id])
  editor.setHostRestrictions({ tools: null })

  // Enter and Shift+Enter move through the render as through any layers.
  editor.select([id])
  expect(resolveEditorProfile(editor.state).layerEdits).toBe('all')
  editor.selectChildren()
  expect([...editor.state.selectedIds]).toEqual([card.id])
  editor.selectParent()
  expect([...editor.state.selectedIds]).toEqual([id])
})

test('selecting a rendered layer ends a text edit first and keeps what was typed', async () => {
  const { editor, graph, node, state } = await editingWorld()
  const instance = createCodeInstance(graph, editor.state.currentPageId, COMPONENT, { x: 0, y: 90 })
  setCodeInstanceLayers(graph, instance.id, rendered('Hello'))
  state.text = 'Hello there'

  const [card] = graph.getChildren(instance.id)
  editor.select([card.id])

  expect(editor.state.inspecting).toBe(true)
  expect(editor.state.editingTextId).toBeNull()
  expect(editor.textEditor?.isActive).toBe(false)
  expect(node().text).toBe('Hello there')
})

test('an editor given a selection that holds a rendered layer reads it from the start', () => {
  const { editor, text } = editorWithRender()
  const { graph } = editor
  const state = createDefaultEditorState(graph.getPages()[0].id)
  state.selectedIds = new Set([text.id])

  const reopened = createEditor({ graph, state })

  expect(resolveEditorProfile(reopened.state).layerEdits).toBe('none')
  expect(() => reopened.updateNode(text.id, { x: 99 })).toThrow(InspectedLayerError)
})

test('the host draws a component again while one of its layers is read', () => {
  const { editor, id, text } = editorWithRender()
  editor.select([text.id])

  editor.asHost(() =>
    editor.recordEdit({ label: 'Draw components', selection: 'keep' }, () => {
      setCodeInstanceLayers(editor.graph, id, rendered('Again'))
    })
  )

  const card = editor.graph.getChildren(id)[0]
  expect(editor.graph.getChildren(card.id)[0].text).toBe('Again')
  // The layer that was read is gone, so the document is edited again.
  expect(editor.state.inspecting).toBe(false)
  expect(() => editor.updateNode(id, { x: 99 })).not.toThrow()
})

test("slot content stays the document's own to change beside what was rendered", () => {
  const { editor, id } = editorWithRender()
  const slot = editor.graph.createNode('FRAME', id, { name: 'Content', width: 50, height: 20 })
  editor.graph.updateNode(slot.id, { pluginData: withCodeSlot(slot, 'default') })

  editor.select([slot.id])
  expect(resolveEditorProfile(editor.state).layerEdits).toBe('all')
  editor.updateNode(slot.id, { width: 80 })
  expect(getNodeOrThrow(editor.graph, slot.id).width).toBe(80)
})

test('the layers that say where their source is are listed in layer order, without slot content', () => {
  const { editor, id, card, text } = editorWithRender()
  const slot = editor.graph.createNode('FRAME', id, { name: 'Content' })
  editor.graph.updateNode(slot.id, {
    pluginData: withCodeSource({ pluginData: withCodeSlot(slot, 'default') }, '9:9')
  })

  expect(codeSourceLayers(editor.graph, id)).toEqual([
    { id: card.id, source: { line: 1, column: 11 } },
    { id: text.id, source: { line: 3, column: 5 } }
  ])
})

test("a project's module is a component by its file, drawn again when the module or props change", () => {
  const button = projectCodeComponent(
    { module: '/src/components/Button.tsx?v=2' },
    { label: 'Buy' }
  )
  expect(button).toEqual({
    framework: 'react',
    filename: 'Button.tsx',
    source: '',
    module: '/src/components/Button.tsx?v=2',
    props: { label: 'Buy' }
  })
  expect(projectCodeComponent({ module: '/src/styles.css' })).toBeUndefined()

  const other = projectCodeComponent({ module: '/src/other/Button.tsx' }, { label: 'Buy' })
  expect(button && other && codeComponentKey(button)).not.toBe(other && codeComponentKey(other))
  expect(button && codeComponentKey(button)).not.toBe(
    button && codeComponentKey({ ...button, props: { label: 'Sell' } })
  )
  // A file that stands alone hashes as before modules were kept.
  expect(codeComponentKey(COMPONENT)).toBe(codeComponentKey({ ...COMPONENT, module: undefined }))
})

test('a component a module exports by name is called by it, and is another than its default', () => {
  const card = projectCodeComponent({ module: '/src/components/ui/card.tsx' })
  const header = projectCodeComponent(
    { module: '/src/components/ui/card.tsx', export: 'CardHeader' },
    {}
  )
  if (!card || !header) throw new Error('The module is a component file.')

  expect(header.export).toBe('CardHeader')
  expect(card).not.toHaveProperty('export')
  expect(codeComponentName(header)).toBe('CardHeader')
  expect(codeComponentName(card)).toBe('card')
  expect(codeComponentKey(header)).not.toBe(codeComponentKey(card))
})

test('an instance whose component renders nothing keeps a size to be seen and picked by', () => {
  const graph = makeSceneGraph()
  const { id } = createCodeInstance(graph, graph.getPages()[0].id, COMPONENT)
  setCodeInstanceLayers(graph, id, { layers: makeSceneGraph(), props: [] })
  const { width, height } = getNodeOrThrow(graph, id)
  expect([width, height]).toEqual([100, 100])
  expect(codeInstanceDrawsNothing(graph, id)).toBe(true)
})

test('an instance draws nothing until a layer in it has text or paint', () => {
  const { graph, id } = instanceWithLayers()
  expect(codeInstanceDrawsNothing(graph, id)).toBe(false)
  const [card] = graph.getChildren(id)
  const [label] = graph.getChildren(card.id)
  graph.updateNode(card.id, { fills: [], strokes: [], effects: [] })
  expect(codeInstanceDrawsNothing(graph, id)).toBe(false)
  graph.updateNode(label.id, { visible: false })
  expect(codeInstanceDrawsNothing(graph, id)).toBe(true)
})
