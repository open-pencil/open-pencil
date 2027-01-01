import { expect } from 'bun:test'

import { createEditor, type Editor, type EditorUndoEntry } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { compareCodeUnits } from '@open-pencil/std/strings'

type Stacks = { undo: readonly EditorUndoEntry[]; redo: readonly EditorUndoEntry[] }

/**
 * The document as stored: every layer, variable, collection, image, and document setting, copied
 * with `structuredClone` as IndexedDB copies what it stores, so nothing in it is shared with the
 * live graph.
 */
function storeDocument(graph: SceneGraph) {
  return structuredClone({
    rootId: graph.rootId,
    nodes: [...graph.nodes],
    images: [...graph.images],
    variables: [...graph.variables],
    collections: [...graph.variableCollections],
    colorSpace: graph.documentColorSpace,
    kind: graph.documentKind,
    libraries: [...graph.enabledLibraries]
  })
}

/** A new graph holding the document `graph` holds, built from a stored copy of it. */
export function rebuildGraph(graph: SceneGraph): SceneGraph {
  const stored = storeDocument(graph)
  const rebuilt = new SceneGraph()
  rebuilt.rootId = stored.rootId
  rebuilt.nodes = new Map(stored.nodes)
  rebuilt.images = new Map(stored.images)
  rebuilt.variables = new Map(stored.variables)
  rebuilt.variableCollections = new Map(stored.collections)
  rebuilt.documentColorSpace = stored.colorSpace
  rebuilt.documentKind = stored.kind
  rebuilt.enabledLibraries = new Map(stored.libraries)
  for (const node of rebuilt.getAllNodes()) {
    if (node.type === 'CONNECTOR') rebuilt.connectorIds.add(node.id)
    if (!node.componentId) continue
    const instances = rebuilt.instanceIndex.get(node.componentId) ?? new Set<string>()
    instances.add(node.id)
    rebuilt.instanceIndex.set(node.componentId, instances)
  }
  return rebuilt
}

/**
 * A layer without its `.fig` edit marks. A step recorded once a drag landed knows the fields as
 * they were, not which the drag marked edited, so undo leaves them marked, as replaying a write
 * always did; a mark only makes export write a value the layer holds anyway.
 */
function withoutEditMarks(node: SceneNode): SceneNode {
  return { ...node, source: { ...node.source, editedFields: [] } }
}

/** What undo must put back: the document's content, in a form `toEqual` compares. */
export function documentState(graph: SceneGraph) {
  const stored = storeDocument(graph)
  const { rootId, variables, collections, colorSpace, libraries } = stored
  const nodes = stored.nodes.map(([id, node]): [string, SceneNode] => [id, withoutEditMarks(node)])
  const byId = <T>(entries: [string, T][]) =>
    Object.fromEntries(entries.toSorted(([a], [b]) => compareCodeUnits(a, b)))
  return {
    rootId,
    nodes: byId<SceneNode>(nodes),
    variables: byId(variables),
    collections: byId(collections),
    colorSpace,
    libraries: byId(libraries)
  }
}

type DocumentState = ReturnType<typeof documentState>

/**
 * An editor on a document rebuilt from a stored copy of `editor`'s, holding a stored copy of its
 * history, as a tab brought back from hibernation would.
 */
export function restoredTwin(editor: Editor, stacks: Stacks): Editor {
  const twin = createEditor({ graph: rebuildGraph(editor.graph), skipInitialGraphSetup: true })
  twin.state.currentPageId = editor.state.currentPageId
  twin.undo.load(stacks)
  return twin
}

/**
 * Checks that the history is data: both stacks survive `structuredClone`, and the copies, loaded
 * into an editor on a rebuilt copy of the document, undo and redo the newest step to `before`
 * and `after`.
 */
export function expectStoredHistoryReplays(
  editor: Editor,
  before: DocumentState,
  after: DocumentState
): void {
  const stacks: Stacks = structuredClone(editor.undo.stacks)
  const twin = restoredTwin(editor, stacks)
  try {
    if (twin.undo.canUndo) {
      twin.undoAction()
      expect(documentState(twin.graph)).toEqual(before)
      twin.redoAction()
      expect(documentState(twin.graph)).toEqual(after)
    } else {
      twin.redoAction()
      expect(documentState(twin.graph)).toEqual(after)
      twin.undoAction()
      expect(documentState(twin.graph)).toEqual(before)
    }
  } finally {
    twin.dispose()
  }
}

/**
 * Makes `edit` on `editor`, whose history must be empty, then undoes, redoes, and undoes it
 * again, checking after each that the document is as it should be and that the history, copied
 * and loaded into an editor on a rebuilt copy of the document, replays the same.
 */
export async function expectStorableEdit(
  editor: Editor,
  edit: () => unknown | Promise<unknown>
): Promise<void> {
  expect(editor.undo.canUndo).toBe(false)
  const before = documentState(editor.graph)
  await edit()
  const after = documentState(editor.graph)
  expect(editor.undo.canUndo).toBe(true)
  expect(after).not.toEqual(before)
  expectStoredHistoryReplays(editor, before, after)
  editor.undoAction()
  expect(documentState(editor.graph)).toEqual(before)
  expectStoredHistoryReplays(editor, before, after)
  editor.redoAction()
  expect(documentState(editor.graph)).toEqual(after)
  expectStoredHistoryReplays(editor, before, after)
  editor.undoAction()
  expect(documentState(editor.graph)).toEqual(before)
  expectStoredHistoryReplays(editor, before, after)
}
