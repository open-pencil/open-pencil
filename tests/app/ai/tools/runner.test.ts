import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'

import type { IconData } from '@open-pencil/core/icons'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import { Run } from '@/app/ai/reply/run'
import { DEFAULT_AGENT_STEPS } from '@/app/ai/reply/step-limit'
import { readToolChange } from '@/app/ai/tools/changes/store'
import { runEditorTool } from '@/app/ai/tools/runner'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { DOCUMENT_REPLACED } from '@/app/automation/execution/editor'
import * as lock from '@/app/automation/execution/lock'
import * as fonts from '@/app/editor/fonts'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'
let store: EditorStore

beforeEach(() => {
  // The automation FigmaAPI reads the viewport size from the window.
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  // A spy on a module export, such as ensureGraphFonts, outlives the file otherwise.
  mock.restore()
  store.dispose()
  Reflect.deleteProperty(globalThis, 'window')
})

test('a call cancelled while it waits for its turn edits nothing', async () => {
  const createShape = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'create_shape'),
    'create_shape'
  )
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  // A first edit holds the document's lock until the test lets it finish.
  const held = createDeferred<undefined>()
  const first = runEditorTool({
    store,
    figma,
    def: { ...createShape, execute: () => held.promise },
    args: {},
    source: 'WebMCP'
  })
  const cancel = new AbortController()
  const queued = runEditorTool({
    store,
    figma,
    def: createShape,
    args: { type: 'RECTANGLE', x: 0, y: 0, width: 40, height: 20 },
    source: 'WebMCP',
    signal: cancel.signal
  })
  cancel.abort()
  // It stops at once, without waiting for its turn.
  await expect(queued).rejects.toThrow()
  held.resolve(undefined)
  await first
  expect(store.graph.getChildren(pageId)).toEqual([])
  expect(store.undo.peekUndo()).toBeUndefined()
})

test('a call whose document was replaced while it waited for its turn edits nothing', async () => {
  const createShape = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'create_shape'),
    'create_shape'
  )
  const { graph } = store
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  // A first edit holds the document's lock, so the second call waits its turn behind it.
  const entered = createDeferred<undefined>()
  const held = createDeferred<undefined>()
  const first = runEditorTool({
    store,
    figma,
    def: {
      ...createShape,
      execute: () => {
        entered.resolve(undefined)
        return held.promise
      }
    },
    args: {},
    source: 'MCP'
  })
  await entered.promise
  // The document is replaced only once the second call waits for the lock, not before.
  const waiting = createDeferred<undefined>()
  const acquire = lock.acquireDocumentEdit
  spyOn(lock, 'acquireDocumentEdit').mockImplementation((editStore, signal) => {
    waiting.resolve(undefined)
    return acquire(editStore, signal)
  })
  const queued = runEditorTool({
    store,
    figma,
    def: createShape,
    args: { type: 'RECTANGLE', x: 0, y: 0, width: 40, height: 20 },
    source: 'MCP'
  })
  await waiting.promise
  store.replaceGraph(new SceneGraph())
  held.resolve(undefined)

  await expect(first).rejects.toThrow(DOCUMENT_REPLACED)
  expect(await queued).toEqual({ error: DOCUMENT_REPLACED })
  expect(graph.getChildren(pageId)).toEqual([])
})

test('a call cancelled while it runs is rolled back once it finishes', async () => {
  const createShape = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'create_shape'),
    'create_shape'
  )
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  const downloaded = createDeferred<undefined>()
  const cancel = new AbortController()
  const call = runEditorTool({
    store,
    figma,
    def: {
      ...createShape,
      execute: async (api, args) => {
        const result = createShape.execute(api, args)
        await downloaded.promise
        return result
      }
    },
    args: { type: 'RECTANGLE', x: 0, y: 0, width: 40, height: 20 },
    source: 'MCP',
    signal: cancel.signal
  })
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
  cancel.abort(new Error('timed out'))
  downloaded.resolve(undefined)

  await expect(call).rejects.toThrow('timed out')
  expect(store.graph.getChildren(pageId)).toEqual([])
  expect(store.undo.peekUndo()).toBeUndefined()
})

test('the next call edits while an earlier one still loads its fonts', async () => {
  const createShape = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'create_shape'),
    'create_shape'
  )
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  const fontsLoaded = createDeferred<boolean>()
  const ensure = spyOn(fonts, 'ensureGraphFonts').mockReturnValueOnce(fontsLoaded.promise)
  const shape = { type: 'TEXT', x: 0, y: 0, width: 40, height: 20 }
  try {
    const first = runEditorTool({ store, figma, def: createShape, args: shape, source: 'MCP' })
    const second = runEditorTool({ store, figma, def: createShape, args: shape, source: 'MCP' })

    await second
    expect(store.graph.getChildren(pageId)).toHaveLength(2)
    fontsLoaded.resolve(false)
    await first
  } finally {
    ensure.mockRestore()
  }
})

test('undoing an asynchronous tool call returns the document to saved', async () => {
  const tool = (name: string) =>
    expectDefined(
      ALL_TOOLS.find((candidate) => candidate.name === name),
      name
    )
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  const ids = [0, 20, 40].map(
    (x) => store.graph.createNode('RECTANGLE', pageId, { x, y: x / 2, width: 100, height: 70 }).id
  )
  store.markDocumentSaved()

  await runEditorTool({ store, figma, def: tool('arrange'), args: { ids }, source: 'MCP' })
  await Promise.resolve()
  expect(store.hasUnsavedChanges()).toBe(true)

  store.undo.undo()
  await Promise.resolve()
  expect(store.hasUnsavedChanges()).toBe(false)
})

test("a reply's property edit is recorded once, as one undo entry", async () => {
  const updateNode = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'update_node'),
    'update_node'
  )
  const pageId = store.state.currentPageId
  const figma = makeFigmaFromStore(store, pageId)
  const rect = store.graph.createNode('RECTANGLE', pageId, { width: 100, height: 70 })
  const run = new Run(DEFAULT_AGENT_STEPS, pageId, false)
  // The atomic tool records its own step; nothing captures the document around it again.
  const recordEdit = spyOn(store, 'recordEdit')
  const recordEditAsync = spyOn(store, 'recordEditAsync')

  await runEditorTool({
    store,
    figma,
    def: updateNode,
    args: { id: rect.id, opacity: 0.5 },
    reply: { run, toolCallId: 'call-1' }
  })

  expect(store.graph.getNode(rect.id)?.opacity).toBe(0.5)
  expect(recordEdit).not.toHaveBeenCalled()
  expect(recordEditAsync).not.toHaveBeenCalled()
  expect(store.undo.peekUndo()?.label).toBe('AI: update_node')
  expect(run.undoCalls.map(({ toolCallId }) => toolCallId)).toEqual(['call-1'])
  expect(run.changedCalls.has('call-1')).toBe(true)
  expect(readToolChange('call-1')).not.toBeNull()
  store.undo.undo()
  expect(store.graph.getNode(rect.id)?.opacity).toBe(1)
  expect(store.undo.canUndo).toBe(false)
})

test("an edit made while a call's fonts load stays out of the call's undo step", async () => {
  const createShape = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'create_shape'),
    'create_shape'
  )
  const pageId = store.state.currentPageId
  const card = store.graph.createNode('RECTANGLE', pageId, { width: 100, height: 70 })
  const fontsLoaded = createDeferred<boolean>()
  const loading = createDeferred<undefined>()
  spyOn(fonts, 'ensureGraphFonts').mockImplementation(() => {
    loading.resolve(undefined)
    return fontsLoaded.promise
  })

  const call = runEditorTool({
    store,
    figma: makeFigmaFromStore(store, pageId),
    def: createShape,
    args: { type: 'TEXT', x: 200, y: 0, width: 40, height: 20 },
    source: 'MCP'
  })
  await loading.promise
  store.updateNodeWithUndo(card.id, { x: 25 }, 'Move')
  fontsLoaded.resolve(true)
  await call

  expect(store.undo.undo()).toBe('Move')
  expect(store.graph.getChildren(pageId)).toHaveLength(2)
  expect(store.undo.undo()).toBe('MCP: create_shape')
  expect(store.graph.getChildren(pageId).map((node) => node.id)).toEqual([card.id])
  expect(store.graph.getNode(card.id)?.x).toBe(0)
})

test("an edit made while a call downloads stays out of the call's undo step", async () => {
  const insertIcon = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'insert_icon'),
    'insert_icon'
  )
  const pageId = store.state.currentPageId
  const card = store.graph.createNode('RECTANGLE', pageId, { width: 100, height: 70 })
  const figma = makeFigmaFromStore(store, pageId)
  const square: IconData = {
    prefix: 'test',
    name: 'square',
    width: 24,
    height: 24,
    paths: [
      {
        vectorNetwork: {
          vertices: [
            { x: 0, y: 0 },
            { x: 24, y: 0 },
            { x: 24, y: 24 }
          ],
          segments: [
            { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
            { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
            { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
          ],
          regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
        },
        fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
        strokes: [],
        tint: []
      }
    ]
  }
  const downloaded = createDeferred<Map<string, IconData>>()
  const downloading = createDeferred<undefined>()
  spyOn(figma.icons, 'icons').mockImplementation(() => {
    downloading.resolve(undefined)
    return downloaded.promise
  })

  const call = runEditorTool({
    store,
    figma,
    def: insertIcon,
    args: { name: 'test:square' },
    source: 'MCP'
  })
  await downloading.promise
  store.updateNodeWithUndo(card.id, { x: 25 }, 'Move')
  downloaded.resolve(new Map([['test:square', square]]))
  await call

  expect(store.graph.getChildren(pageId)).toHaveLength(2)
  expect(store.undo.undo()).toBe('MCP: insert_icon')
  expect(store.graph.getChildren(pageId).map((node) => node.id)).toEqual([card.id])
  expect(store.graph.getNode(card.id)?.x).toBe(25)
  expect(store.undo.undo()).toBe('Move')
  expect(store.graph.getNode(card.id)?.x).toBe(0)
})

test('the layer a slow edit works on pulses until the call ends, even when it fails', async () => {
  const generateImage = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'generate_image'),
    'generate_image'
  )
  const pageId = store.state.currentPageId
  const hero = store.graph.createNode('RECTANGLE', pageId, { width: 300, height: 200 })
  const figma = makeFigmaFromStore(store, pageId)
  const marked = spyOn(store, 'aiMarkActive')
  const cleared = spyOn(store, 'aiClearActive')
  const generating = createDeferred<undefined>()
  const generated = createDeferred<undefined>()
  const call = runEditorTool({
    store,
    figma,
    def: {
      ...generateImage,
      execute: async () => {
        generating.resolve(undefined)
        await generated.promise
        throw new Error('The image backend returned no image')
      }
    },
    args: { id: hero.id, prompt: 'a lighthouse' },
    source: 'MCP'
  })
  await generating.promise
  expect(marked.mock.calls).toEqual([[[hero.id]]])
  expect(cleared).not.toHaveBeenCalled()

  generated.resolve(undefined)
  await expect(call).rejects.toThrow('The image backend returned no image')
  expect(cleared.mock.calls).toEqual([[[hero.id]]])
})

function renameTargets() {
  const collection = store.graph.createCollection('Theme')
  const gap = store.graph.createVariable('gap', 'FLOAT', collection.id, 8)
  store.graph.createVariable('inset', 'FLOAT', collection.id, 4)
  const run = (name: string, args: Record<string, unknown>) =>
    runEditorTool({
      store,
      figma: makeFigmaFromStore(store, store.state.currentPageId),
      def: expectDefined(
        ALL_TOOLS.find((tool) => tool.name === name),
        name
      ),
      args,
      source: 'MCP'
    })
  const names = () => [
    store.graph.variableCollections.get(collection.id)?.name,
    store.graph.variables.get(gap.id)?.name
  ]
  return { collection, gap, run, names }
}

test('renaming a variable and a collection are one undo step each', async () => {
  const { collection, gap, run, names } = renameTargets()
  await run('set_variable', { id: gap.id, name: 'space' })
  await run('update_collection', { id: collection.id, name: 'Spacing' })
  expect(names()).toEqual(['Spacing', 'space'])

  store.undo.undo()
  expect(names()).toEqual(['Theme', 'space'])
  store.undo.undo()
  expect(names()).toEqual(['Theme', 'gap'])
  expect(store.undo.canUndo).toBe(false)
  store.undo.redo()
  store.undo.redo()
  expect(names()).toEqual(['Spacing', 'space'])
})

test('adding, renaming and deleting modes in one call is one undo step', async () => {
  const { collection, gap, run } = renameTargets()
  const state = () =>
    structuredClone({
      modes: store.graph.variableCollections.get(collection.id)?.modes,
      defaultModeId: store.graph.variableCollections.get(collection.id)?.defaultModeId,
      values: store.graph.variables.get(gap.id)?.valuesByMode
    })
  const before = state()
  await run('update_collection', {
    id: collection.id,
    add_modes: ['Compact', 'Wide'],
    delete_modes: [collection.defaultModeId]
  })
  const after = state()
  expect(after.modes?.map((mode) => mode.name)).toEqual(['Compact', 'Wide'])

  store.undo.undo()
  expect(state()).toEqual(before)
  expect(store.undo.canUndo).toBe(false)
  store.undo.redo()
  expect(state()).toEqual(after)
})

test('a refused name also rolls back the value set in the same call', async () => {
  const { collection, gap, run, names } = renameTargets()
  const mode = collection.defaultModeId
  const args = { id: gap.id, name: 'inset', mode, value: '16' }
  await expect(run('set_variable', args)).rejects.toThrow('duplicate variable name')
  expect(names()).toEqual(['Theme', 'gap'])
  expect(store.graph.variables.get(gap.id)?.valuesByMode[mode]).toBe(8)
  expect(store.undo.canUndo).toBe(false)
})

test('a quick edit does not pulse', async () => {
  const setFill = expectDefined(
    ALL_TOOLS.find((tool) => tool.name === 'set_fill'),
    'set_fill'
  )
  const pageId = store.state.currentPageId
  const card = store.graph.createNode('RECTANGLE', pageId, { width: 100, height: 70 })
  const marked = spyOn(store, 'aiMarkActive')
  await runEditorTool({
    store,
    figma: makeFigmaFromStore(store, pageId),
    def: setFill,
    args: { id: card.id, color: '#ff0000' },
    source: 'MCP'
  })
  expect(marked).not.toHaveBeenCalled()
})
