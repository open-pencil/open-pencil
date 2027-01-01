import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'

import { isPlainObject, mapValues, pick } from 'es-toolkit'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { ALL_TOOLS, type ToolDef } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { captureGraphCheckpoint } from '@open-pencil/scene-graph/checkpoint'
import { expectDefined } from '@open-pencil/test-support/assert'
import { HEAVY_TEST_TIMEOUT_MS } from '@open-pencil/test-support/heavy'

import { startRun, type Run } from '@/app/ai/reply/run'
import { DEFAULT_AGENT_STEPS } from '@/app/ai/reply/step-limit'
import { readToolChange } from '@/app/ai/tools/changes/store'
import { runEditorTool } from '@/app/ai/tools/runner'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'
import { presenceOf } from '@/app/presence/registry'

let store: EditorStore

beforeEach(() => {
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  mock.restore()
  store.dispose()
  Reflect.deleteProperty(globalThis, 'window')
})

type Shown = 'COMPONENT' | 'FRAME'

const layersOf = (graph: SceneGraph, rootId: string) =>
  graph.flattenTree(rootId).map(({ node }) => node)

/**
 * An instance `Use` whose slot, which nobody edited, holds `Plain` and `Shown`. `Shown` holds an
 * instance of `Panel`, whose own slot holds `Deep`: a layer that takes a new id once `Shown`, as a
 * component, becomes an instance. There are `deepLayers` of those.
 */
function unclaimedSlot(shown: Shown, pageId = store.state.currentPageId, deepLayers = 1) {
  const { graph } = store
  const withSlot = (name: string) => {
    const component = graph.createNode('COMPONENT', pageId, {
      name,
      width: 200,
      height: 200,
      componentPropertyDefinitions: [{ id: name, name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    const slot = graph.createNode('FRAME', component.id, {
      name: `${name} slot`,
      width: 180,
      height: 180,
      componentPropertyReferences: [{ propertyId: name, field: 'SLOT_CONTENT' }]
    })
    return { component, slot }
  }
  const panel = withSlot('Panel')
  for (let index = 0; index < deepLayers; index++) {
    graph.createNode('RECTANGLE', panel.slot.id, { name: 'Deep', width: 10, height: 10 })
  }
  const card = withSlot('Card')
  graph.createNode('RECTANGLE', card.slot.id, { name: 'Plain', width: 20, height: 20 })
  const held = graph.createNode(shown, card.slot.id, { name: 'Shown', width: 60, height: 60 })
  graph.createInstance(panel.component.id, held.id, { name: 'Panel use' })
  const use = expectDefined(graph.createInstance(card.component.id, pageId, { name: 'Use' }))
  for (const page of graph.getPages()) {
    store.runLayoutForNode(page.id)
  }
  store.markDocumentSaved()
  return {
    pageId,
    named: (name: string) =>
      expectDefined(
        layersOf(graph, use.id).find((node) => node.name === name),
        name
      )
  }
}

const toolNamed = (name: string) =>
  expectDefined(
    ALL_TOOLS.find((tool) => tool.name === name),
    name
  )

function call(def: ToolDef, args: Record<string, unknown>, run?: Run) {
  return runEditorTool({
    store,
    figma: makeFigmaFromStore(store, store.state.currentPageId),
    def,
    args,
    source: 'MCP',
    reply: run && { run, toolCallId: 'call-1' }
  })
}

const EDITED_FIELDS = [
  'name',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'skew',
  'opacity',
  'horizontalConstraint',
  'verticalConstraint'
] as const

/** `value` with each layer id in it replaced by the layer's name, as two documents share no ids. */
function withLayerNames(value: unknown): unknown {
  if (typeof value === 'string') {
    return store.graph.getNode(value)?.name ?? value
  }
  if (Array.isArray(value)) {
    return value.map(withLayerNames)
  }
  return isPlainObject(value) ? mapValues(value, withLayerNames) : value
}

/** All a reply's call leaves behind, on a document whose slot shows a component or a frame. */
async function callInSlot(shown: Shown, tool: string, layer: string, args: object) {
  store.dispose()
  store = createEditorStore(new SceneGraph())
  const viewed = store.state.currentPageId
  const { named } = unclaimedSlot(shown, store.graph.addPage('Other').id)
  const { id } = named(layer)
  const run = startRun(store, DEFAULT_AGENT_STEPS)
  const recordEditAsync = spyOn(store, 'recordEditAsync')
  const result = await call(toolNamed(tool), { id, ...args }, run)
  const change = expectDefined(readToolChange('call-1'))
  const [agent] = presenceOf(store).agents.value
  return {
    atomic: recordEditAsync.mock.calls.length === 0,
    result: withLayerNames(result),
    edited: pick(expectDefined(store.graph.getNode(id)), EDITED_FIELDS),
    label: store.undo.peekUndo()?.label,
    changed: withLayerNames({ pageId: change.pageId, nodeIds: change.nodeIds }),
    calls: { changed: [...run.changedCalls], undo: run.undoCalls.map((undo) => undo.toolCallId) },
    agent: withLayerNames(pick(agent, ['status', 'pageId', 'cursor', 'outline'])),
    highlighted: new Set(agent.selection?.map(withLayerNames)),
    viewKept: store.state.currentPageId === viewed
  }
}

const claims: Array<[string, object]> = [
  ['update_node', { x: 5 }],
  ['update_node', { y: 6 }],
  ['update_node', { rotation: 30 }],
  ['update_node', { skew: 10 }],
  ['update_node', { opacity: 0.5, x: 5 }],
  ['set_constraints', { horizontal: 'MAX', vertical: 'CENTER' }]
]

const cases = claims.flatMap(([tool, args]) =>
  ['Plain', 'Shown'].map((layer) => [tool, JSON.stringify(args), layer, args] as const)
)

test.each(cases)(
  '%s %s on %s leaves what it leaves in a slot without a component',
  async (tool, _, layer, args) => {
    const inComponentSlot = await callInSlot('COMPONENT', tool, layer, args)
    const inFrameSlot = await callInSlot('FRAME', tool, layer, args)
    expect(inFrameSlot.atomic).toBe(true)
    expect(inFrameSlot.highlighted).toEqual(new Set(['Use', layer]))
    expect(inComponentSlot).toEqual({
      ...inFrameSlot,
      atomic: false,
      // The shown copy changes with the first edit of its slot too, as it becomes an instance.
      highlighted: new Set(['Use', 'Shown', layer])
    })
  }
)

test.each(cases)(
  '%s %s on %s undoes, redoes and saves the first edit of a slot',
  async (tool, _, layer, args) => {
    const { graph } = store
    const { pageId, named } = unclaimedSlot('COMPONENT')
    const { id } = named(layer)
    const before = captureGraphCheckpoint(graph).nodes

    await call(toolNamed(tool), { id, ...args })
    const after = captureGraphCheckpoint(graph).nodes

    expect(store.undo.undo()).toBe(`MCP: ${tool}`)
    expect(store.undo.canUndo).toBe(false)
    expect(captureGraphCheckpoint(graph).nodes).toEqual(before)
    await Promise.resolve()
    expect(store.hasUnsavedChanges()).toBe(false)

    store.undo.redo()
    expect(captureGraphCheckpoint(graph).nodes).toEqual(after)
    expect(graph.getNode(named('Panel use').parentId ?? '')?.type).toBe('INSTANCE')
    const saved = await exportFigFile(graph)
    const reopened = await parseFigFile(saved.slice().buffer)
    const names = (of: SceneGraph, page: string) =>
      layersOf(of, page).map((node) => `${node.type} ${node.name}`)
    expect(names(reopened, expectDefined(reopened.getPages().at(0)).id)).toEqual(
      names(graph, pageId)
    )
  }
)

test('the selection follows a layer through the call, undo and redo', async () => {
  const { named } = unclaimedSlot('COMPONENT')
  const selected = () => [...store.state.selectedIds]
  const old = named('Deep').id
  store.select([old, named('Plain').id])

  await call(toolNamed('update_node'), { id: named('Plain').id, x: 5 })
  expect(named('Deep').id).not.toBe(old)
  expect(selected()).toEqual([named('Deep').id, named('Plain').id])

  store.undo.undo()
  expect(selected()).toEqual([old, named('Plain').id])
  store.undo.redo()
  expect(selected()).toEqual([named('Deep').id, named('Plain').id])
})

test('a call that fails after it claimed the slot leaves the document as it was', async () => {
  const { graph } = store
  const { named } = unclaimedSlot('COMPONENT')
  store.select([named('Deep').id])
  const selected = [...store.state.selectedIds]
  const before = captureGraphCheckpoint(graph).nodes
  const updateNode = toolNamed('update_node')
  const breaking: ToolDef = {
    ...updateNode,
    execute: (figma, args) => {
      void updateNode.execute(figma, args)
      throw new Error('Broke midway')
    }
  }

  await expect(call(breaking, { id: named('Plain').id, x: 5 })).rejects.toThrow('Broke midway')

  expect(captureGraphCheckpoint(graph).nodes).toEqual(before)
  expect([...store.state.selectedIds]).toEqual(selected)
  expect(store.undo.canUndo).toBe(false)
  await Promise.resolve()
  expect(store.hasUnsavedChanges()).toBe(false)
})

test.each([
  ['takes', 9_990],
  ['refuses', 10_001]
])(
  'the first edit of a slot %s %i layers with new ids',
  async (outcome, count) => {
    const { graph } = store
    const { named } = unclaimedSlot('COMPONENT', store.state.currentPageId, count)
    const before = captureGraphCheckpoint(graph).nodes
    const undoStep = store.undo.peekUndo()
    const edit = call(toolNamed('update_node'), { id: named('Plain').id, x: 5 })
    if (outcome === 'takes') {
      await edit
      expect(named('Plain').x).toBe(5)
      return
    }
    await expect(edit).rejects.toThrow('one atomic agent edit may change at most 10000')
    expect(captureGraphCheckpoint(graph).nodes).toEqual(before)
    expect(store.undo.peekUndo()).toBe(undoStep)
  },
  HEAVY_TEST_TIMEOUT_MS
)

test('only the first edit of a slot that shows a component leaves the atomic path', async () => {
  const recordEditAsync = spyOn(store, 'recordEditAsync')
  const { named } = unclaimedSlot('COMPONENT')
  const { id } = named('Plain')
  await call(toolNamed('update_node'), { id, opacity: 0.5 })
  expect(recordEditAsync).not.toHaveBeenCalled()
  await call(toolNamed('update_node'), { id, x: 5 })
  expect(recordEditAsync).toHaveBeenCalledTimes(1)
  await call(toolNamed('update_node'), { id, x: 6 })
  expect(recordEditAsync).toHaveBeenCalledTimes(1)
})
