import { describe, expect, test } from 'bun:test'

import { openCollabRoom, type RoomEditor } from '#collab/room/session'
import { claimRoot } from '#collab/shared-tree/fields'
import type * as Y from 'yjs'

import { SceneGraph, type SceneGraphEventHandlers } from '@open-pencil/scene-graph'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

/** An editor whose document name a test reads. */
type NamedEditor = RoomEditor & { name: string }

/** An editor of its own graph that only shows what the room sends, as an embed's is. */
function viewer(graph = new SceneGraph()): NamedEditor {
  const editor = {
    graph,
    name: 'Untitled',
    isReadOnly: () => true,
    onEditorEvent: () => () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined,
    adoptChanges: (apply: () => void) => apply(),
    get currentPageId() {
      return graph.getPages()[0]?.id ?? graph.rootId
    },
    switchPage: async () => undefined,
    get documentName() {
      return editor.name
    },
    setDocumentName(name: string) {
      editor.name = name
    },
    onDocumentRenamed: () => () => undefined
  }
  return editor
}

/**
 * An editor of its own graph whose edits reach the room: it sends the graph's own layer events,
 * and has no history or pages of its own to report.
 */
function writer(graph: SceneGraph): NamedEditor {
  const handlerOf = {
    'node:created': 'created',
    'node:updated': 'updated',
    'node:reparented': 'reparented',
    'node:reordered': 'reordered',
    'node:deleted': 'deleted'
  } satisfies Partial<Record<string, keyof SceneGraphEventHandlers>>
  const onEditorEvent: RoomEditor['onEditorEvent'] = (event, handler) => {
    const key: keyof SceneGraphEventHandlers | undefined =
      event in handlerOf ? handlerOf[event as keyof typeof handlerOf] : undefined
    return key ? graph.onNodeEvents({ [key]: handler }) : () => undefined
  }
  // Kept on the viewer itself, whose name and page are read as they change.
  return Object.assign(viewer(graph), { isReadOnly: () => false, onEditorEvent })
}

describe('openCollabRoom', () => {
  test('a peer without presence receives the room’s document and stays out of everyone’s presence', async () => {
    const rooms = createMemoryRooms()
    const source = new SceneGraph()
    const page = source.getPages()[0]
    if (!page) throw new Error('Expected a page')
    source.createNode('RECTANGLE', page.id, { name: 'Card' })
    const owner = viewer(source)
    owner.name = 'Launch'
    const sharer = openCollabRoom({ roomId: 'room', editor: owner, joinRoom: rooms.join })
    sharer.shareDocument()

    const embed = viewer()
    const watcher = openCollabRoom({
      roomId: 'room',
      editor: embed,
      joinRoom: rooms.join,
      presence: false
    })
    await rooms.settle()

    expect(watcher.hasDocument()).toBe(true)
    expect(embed.graph.rootId).toBe(source.rootId)
    expect([...embed.graph.getAllNodes()].some((node) => node.name === 'Card')).toBe(true)
    expect(embed.name).toBe('Launch')
    // Only the sharer's own presence: the watcher published none.
    expect([...sharer.awareness.getStates().keys()]).toEqual([sharer.awareness.clientID])

    watcher.dispose()
    sharer.dispose()
  })

  test('an editor follows the room’s document once it shows the room’s root, held edits sent', async () => {
    const rooms = createMemoryRooms()
    // Two copies of one stored document, opened in two places: the same root and page.
    const ids = () => {
      let next = 0
      return () => `layer-${++next}`
    }
    const held = new SceneGraph(ids())
    const holder = openCollabRoom({
      roomId: 'room',
      editor: writer(held),
      joinRoom: rooms.join,
      holdsDocument: true
    })
    // It shows the document, but the room's root has not reached it, so its edit stays back.
    expect(holder.hasDocument()).toBe(true)
    expect(holder.followsRoomDocument()).toBe(false)
    const page = held.getPages()[0]
    if (!page) throw new Error('Expected a page')
    held.createNode('RECTANGLE', page.id, { name: 'Drawn while the room loaded' })
    await rooms.settle()

    const shared = new SceneGraph(ids())
    const sharer = openCollabRoom({ roomId: 'room', editor: writer(shared), joinRoom: rooms.join })
    sharer.shareDocument()
    expect(sharer.followsRoomDocument()).toBe(true)
    await rooms.settle()

    expect(holder.followsRoomDocument()).toBe(true)
    expect([...shared.getAllNodes()].map((node) => node.name)).toContain(
      'Drawn while the room loaded'
    )
    holder.dispose()
    expect(holder.followsRoomDocument()).toBe(false)
    sharer.dispose()
  })

  test('an editor does not follow the room’s document while only the room’s root has reached it', () => {
    const rooms = createMemoryRooms()
    const graph = new SceneGraph()
    const room: { doc?: Y.Doc } = {}
    const holder = openCollabRoom({
      roomId: 'room',
      editor: viewer(graph),
      joinRoom: rooms.join,
      holdsDocument: true,
      openSavedCopy: (_roomId, ydoc) => {
        room.doc = ydoc
        return { whenSynced: Promise.resolve(), destroy: () => undefined }
      }
    })
    if (!room.doc) throw new Error('Expected the room’s document')
    // The root the editor's document has, claimed before any of its layers arrive.
    claimRoot(room.doc.getMap('meta'), graph.rootId)

    expect(holder.hasDocument()).toBe(true)
    expect(holder.followsRoomDocument()).toBe(false)
    holder.dispose()
  })
})
