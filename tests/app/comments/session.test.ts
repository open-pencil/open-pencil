import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'bun:test'

import { shallowRef } from 'vue'

import type { JoinCollabRoom } from '@open-pencil/collab'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import type { CommentThread } from '@open-pencil/scene-graph'
import {
  COMMENT_SORTS,
  listCommentThreads,
  readComments,
  writeComments
} from '@open-pencil/scene-graph/comments'

import { executeWithDocumentUndo } from '@/app/automation/execution/editor'
import { openDocumentRoom, roomForStore, leaveRoom } from '@/app/collab/rooms'
import { useComments } from '@/app/comments/use'
import { setActiveEditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'

function thread(id: string, pageId = '0:1'): CommentThread {
  return {
    id,
    pageId,
    x: 0,
    y: 0,
    author: 'Ada',
    text: id,
    createdAt: '2026-10-08T10:00:00.000Z',
    updatedAt: '2026-10-08T10:00:00.000Z',
    resolved: false,
    replies: []
  }
}

const ids = (list: CommentThread[]) => list.map((entry) => entry.id)

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
})

/** A fresh document made the active one, as opening a tab does. */
function openDocument() {
  const store = createEditorStore()
  stores.push(store)
  setActiveEditorStore(store)
  return store
}

/** Leave a comment the way the canvas does: a draft at a point, then its text. */
function comment(store: ReturnType<typeof openDocument>, x: number, y: number, text: string) {
  const comments = useComments()
  comments.startDraft({ pageId: store.state.currentPageId, x, y })
  comments.addThread(text)
  const added = comments.threads.value.at(-1)
  if (!added) throw new Error('No comment added')
  return added
}

test('a comment lands in the document it was written in, not the next one opened', () => {
  const first = openDocument()
  comment(first, 10, 10, 'mine')
  const second = openDocument()
  expect(useComments().threads.value).toEqual([])
  comment(second, 10, 10, 'other')

  expect(readComments(first.graph).map((entry) => entry.text)).toEqual(['mine'])
  expect(readComments(second.graph).map((entry) => entry.text)).toEqual(['other'])
})

test('making the same document active again keeps the open thread', () => {
  const store = openDocument()
  const added = comment(store, 10, 10, 'open me')
  expect(useComments().activeThreadId.value).toBe(added.id)

  // Panes of one tab take turns as the active one without switching documents.
  setActiveEditorStore(store)
  expect(useComments().activeThreadId.value).toBe(added.id)
})

test('commenting marks the document changed without adding an undo step', () => {
  const store = openDocument()
  store.markDocumentSaved()
  const canUndo = store.undo.canUndo

  comment(store, 10, 10, 'a')

  expect(store.hasUnsavedChanges()).toBe(true)
  expect(store.undo.canUndo).toBe(canUndo)
})

test('comments written to the document from elsewhere show up', async () => {
  const store = openDocument()
  writeComments(store.graph, [thread('x', store.state.currentPageId)])
  await Promise.resolve()

  expect(ids(useComments().threads.value)).toEqual(['x'])
})

test('a pin stays where its layer was when the layer is deleted, even if it was never drawn', async () => {
  const store = openDocument()
  const pageId = store.state.currentPageId
  const rect = store.graph.createNode('RECTANGLE', pageId, {
    x: 100,
    y: 50,
    width: 80,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 }, opacity: 1, visible: true }]
  })
  const pinned = comment(store, 110, 55, 'on the rectangle')
  expect(pinned.nodeId).toBe(rect.id)

  store.graph.updateNode(rect.id, { x: 300 })
  store.graph.deleteNode(rect.id)
  await Promise.resolve()

  const [detached] = readComments(store.graph)
  expect(detached?.nodeId).toBeNull()
  expect(detached && useComments().pinPosition(detached)).toEqual({ x: 310, y: 55 })
})

test("a pin on a spec's block stays on the spec when the block is deleted", async () => {
  const store = openDocument()
  const pageId = store.state.currentPageId
  const spec = store.graph.createNode('SPEC', pageId, { x: 0, y: 0, width: 400, height: 300 })
  const block = store.graph.createNode('RECTANGLE', spec.id, {
    x: 20,
    y: 100,
    width: 360,
    height: 60,
    fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 }, opacity: 1, visible: true }]
  })
  const pinned = comment(store, 40, 115, 'on the block')
  expect(pinned.nodeId).toBe(block.id)

  store.graph.deleteNode(block.id)
  await Promise.resolve()

  const [kept] = readComments(store.graph)
  expect(kept?.nodeId).toBe(spec.id)
  expect(kept && useComments().pinPosition(kept)).toEqual({ x: 40, y: 115 })
})

test('going to a comment opens its page and its thread', async () => {
  const store = openDocument()
  const first = store.state.currentPageId
  const added = comment(store, 40, 40, 'on page one')
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  await store.switchPage(store.graph.addPage('Second').id)
  expect(store.state.currentPageId).not.toBe(first)

  await useComments().focusThread(added.id)

  expect(store.state.currentPageId).toBe(first)
  expect(useComments().activeThreadId.value).toBe(added.id)
})

test('a collaborator’s save that lacks this session’s comment does not lose it', async () => {
  const store = openDocument()
  comment(store, 10, 10, 'mine')

  // Their copy was written before ours arrived, so it replaces the list whole.
  writeComments(store.graph, [thread('theirs', store.state.currentPageId)])
  await Promise.resolve()

  const texts = readComments(store.graph).map((entry) => entry.text)
  expect(texts.toSorted()).toEqual(['mine', 'theirs'])
  expect(useComments().threads.value).toHaveLength(2)
})

test('an agent’s comment is not an undo step either, as comments stay out of undo', async () => {
  const store = openDocument()
  const canUndo = store.undo.canUndo
  const figma = new FigmaAPI(store.graph)
  const addComment = ALL_TOOLS.find((tool) => tool.name === 'add_comment')
  if (!addComment) throw new Error('add_comment missing')

  await executeWithDocumentUndo(store, store.state.currentPageId, 'Agent: add_comment', () =>
    Promise.resolve(addComment.execute(figma, { text: 'Tighten the spacing', x: 4, y: 4 }))
  )
  await Promise.resolve()

  expect(useComments().threads.value).toHaveLength(1)
  expect(store.undo.canUndo).toBe(canUndo)
})

test('a comment is signed by who the tab is in its room, and “Only mine” follows that', () => {
  const store = openDocument()
  const color = { r: 0.13, g: 0.59, b: 0.95, a: 1 }
  // A room that never connects: only who the tab is there matters here.
  const silent: JoinCollabRoom = () => ({
    makeAction: () => [() => undefined, () => undefined],
    onPeerJoin: () => undefined,
    onPeerLeave: () => undefined,
    signalingConnected: () => false,
    discoveryMs: 0,
    media: null,
    leave: async () => undefined
  })
  openDocumentRoom(store, `cloud:${crypto.randomUUID()}:0`, silent, {
    name: shallowRef('Grace Hopper'),
    color
  })
  try {
    // Someone else's thread first, then this tab's own.
    writeComments(store.graph, [thread('theirs', store.state.currentPageId)])
    const added = comment(store, 10, 10, 'from the account')
    expect(added).toMatchObject({ author: 'Grace Hopper', authorColor: color })
    const mine = listCommentThreads(useComments().threads.value, {
      query: '',
      showResolved: true,
      onlyPage: false,
      pageId: store.state.currentPageId,
      onlyMine: true,
      author: useComments().author.value,
      sort: COMMENT_SORTS[0]
    })
    expect(ids(mine)).toEqual([added.id])
  } finally {
    const room = roomForStore(store)
    if (room) leaveRoom(room)
  }
})
