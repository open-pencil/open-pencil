import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { fontManager } from '@open-pencil/core/text'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  DOCUMENT_REPLACED,
  executeWithDocumentUndo,
  recordAgentEdit
} from '@/app/automation/execution/editor'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'

let store: EditorStore

beforeEach(() => {
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  store.dispose()
  Reflect.deleteProperty(globalThis, 'window')
})

test('undoing an automation edit that awaits returns the document to saved', async () => {
  const pageId = store.state.currentPageId
  store.markDocumentSaved()

  await executeWithDocumentUndo(store, pageId, 'Agent: eval', async () => {
    await Promise.resolve()
    store.graph.createNode('RECTANGLE', pageId, { width: 40, height: 20 })
    await Promise.resolve()
  })
  await Promise.resolve()
  expect(store.hasUnsavedChanges()).toBe(true)

  expect(store.undo.undo()).toBe('Agent: eval')
  await Promise.resolve()
  expect(store.graph.getChildren(pageId)).toEqual([])
  expect(store.hasUnsavedChanges()).toBe(false)
})

test('overlapping agent font loads keep existing artwork visible', async () => {
  const { graph } = store
  const pageId = store.state.currentPageId
  const frames = Array.from({ length: 3 }, () => graph.createNode('FRAME', pageId))
  const existing = graph.createNode('TEXT', frames[0].id, { text: 'Existing label' })
  const started = createDeferred<undefined>()
  const releaseFonts = createDeferred<Record<string, string[]>>()
  let loading = 0
  const load = spyOn(fontManager, 'ensureFallbackPack').mockImplementation(() => {
    if (++loading === frames.length) started.resolve(undefined)
    return releaseFonts.promise
  })
  const calls = frames.map((frame, index) =>
    executeWithDocumentUndo(store, pageId, 'Agent: eval', async () =>
      graph.createNode('TEXT', frame.id, { text: `New label ${index}` })
    )
  )

  try {
    await started.promise
    expect(frames.map(({ id }) => fontManager.isNodeBlocked(graph, id))).toEqual([
      false,
      false,
      false
    ])
    expect(fontManager.isNodeBlocked(graph, existing.id)).toBe(false)
    for (const frame of frames) {
      expect(fontManager.isNodeBlocked(graph, frame.childIds.at(-1) ?? '')).toBe(true)
    }
  } finally {
    releaseFonts.resolve({})
    await Promise.allSettled(calls)
    load.mockRestore()
  }

  for (const node of await Promise.all(calls)) {
    expect(fontManager.isNodeBlocked(graph, node.id)).toBe(false)
  }
})

test('an agent edit fails and is rolled back when the document is replaced while it waits', async () => {
  const { graph } = store
  const pageId = store.state.currentPageId
  const loaded = createDeferred<undefined>()
  const edit = recordAgentEdit(store, { label: 'Agent: import', pageId }, async () => {
    await loaded.promise
    return graph.createNode('FRAME', pageId).id
  })

  store.replaceGraph(new SceneGraph())
  loaded.resolve(undefined)

  await expect(edit).rejects.toThrow(DOCUMENT_REPLACED)
  expect(graph.getChildren(pageId)).toEqual([])
  expect(store.undo.canUndo).toBe(false)
})

/**
 * An instance whose slot holds `Plain` and shows a component that holds an instance of another,
 * whose own slot holds `Deep`.
 */
function nestedSlots() {
  const { graph } = store
  const page = store.state.currentPageId
  const withSlot = (id: string) => {
    const component = graph.createNode('COMPONENT', page, {
      name: id,
      componentPropertyDefinitions: [{ id, name: 'Slot', type: 'SLOT', defaultValue: '' }]
    })
    const slot = graph.createNode('FRAME', component.id, {
      componentPropertyReferences: [{ propertyId: id, field: 'SLOT_CONTENT' }]
    })
    return { component, slot }
  }
  const inner = withSlot('inner')
  graph.createNode('RECTANGLE', inner.slot.id, { name: 'Deep' })
  const outer = withSlot('outer')
  graph.createNode('RECTANGLE', outer.slot.id, { name: 'Plain' })
  const shown = graph.createNode('COMPONENT', outer.slot.id, { name: 'Shown' })
  graph.createInstance(inner.component.id, shown.id)
  const use = expectDefined(graph.createInstance(outer.component.id, page), 'instance')
  return (name: string) =>
    expectDefined(graph.flattenTree(use.id).find(({ node }) => node.name === name)?.node, name).id
}

test('the selection follows the new ids a script gives layers', async () => {
  const idOf = nestedSlots()
  const before = idOf('Deep')
  store.select([before])
  const goneSelected = () => [...store.state.selectedIds].filter((id) => !store.graph.getNode(id))

  await executeWithDocumentUndo(store, store.state.currentPageId, 'Agent: eval', async () => {
    expectDefined(new FigmaAPI(store.graph).getNodeById(idOf('Plain')), 'Plain').x = 5
  })

  expect(idOf('Deep')).not.toBe(before)
  expect([...store.state.selectedIds]).toEqual([idOf('Deep')])
  store.undoAction()
  expect(idOf('Deep')).toBe(before)
  expect(goneSelected()).toEqual([])
  store.select([before])
  store.redoAction()
  expect(goneSelected()).toEqual([])
})
