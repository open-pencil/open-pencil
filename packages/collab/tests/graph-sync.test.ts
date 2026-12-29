import { describe, expect, spyOn, test } from 'bun:test'

import {
  createYjsGraphSync,
  openCollabRoom,
  registerYjsObservers,
  type CollabEditor,
  type CollabRoom,
  decodeNodeFromYjs,
  type RoomEditor
} from '#collab/index'
import * as Y from 'yjs'

import { SceneGraph, type DerivedTextGlyph, type SourceMetadata } from '@open-pencil/scene-graph'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation,
  type SlideSettings
} from '@open-pencil/scene-graph/slides'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

/** An editor with nothing to redraw and no edits of its own, as a server reading a room has. */
function headlessEditor(graph: SceneGraph): CollabEditor {
  return {
    graph,
    isReadOnly: () => true,
    onEditorEvent: () => () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined
  }
}

function graphSync(ydoc: Y.Doc, editor: CollabEditor) {
  return createYjsGraphSync({
    getEditor: () => editor,
    getYdoc: () => ydoc,
    getYnodes: () => ydoc.getMap('nodes'),
    getYimages: () => ydoc.getMap('images'),
    setSuppressYjsEvents: () => undefined
  })
}

/** What a guest's graph holds once it reads a room as a relay stores it. */
function readRoom(room: Y.Doc): SceneGraph {
  const ydoc = new Y.Doc()
  const graph = new SceneGraph()
  const editor = headlessEditor(graph)
  const sync = graphSync(ydoc, editor)
  registerYjsObservers({
    editor,
    ynodes: ydoc.getMap<Y.Map<unknown>>('nodes'),
    yimages: ydoc.getMap('images'),
    getSuppressYjsEvents: () => false,
    setSuppressGraphSync: () => undefined,
    applyYjsToGraph: sync.applyYjsToGraph
  })
  Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(room))
  return graph
}

describe('room document to graph', () => {
  test('carries slides with their notes and transitions, and their layers with animations', () => {
    const source = new SceneGraph()
    const row = createSlideRow(source, createSlideGrid(source, source.getPages()[0].id).id)
    const slide = createSlide(source, row.id)
    const settings = {
      skipped: true,
      notes: 'Say hello',
      transition: {
        style: 'DISSOLVE',
        duration: 0.5,
        easing: easingPreset('SPRING_PRESET_ONE'),
        timing: { type: 'AFTER_DELAY', delay: 2 }
      }
    } satisfies SlideSettings
    source.updateNode(slide.id, { slide: settings })
    const title = source.createNode('TEXT', slide.id, { animation: defaultLayerAnimation(0) })
    const room = new Y.Doc()
    graphSync(room, headlessEditor(source)).syncAllNodesToYjs()

    const graph = readRoom(room)
    expect(graph.getNode(slide.id)).toMatchObject({
      type: 'SLIDE',
      parentId: row.id,
      slide: settings
    })
    expect(graph.getNode(title.id)?.animation).toEqual(defaultLayerAnimation(0))
  })

  test('reads a room saved as a Yjs update into a graph without an editor', () => {
    const source = new SceneGraph()
    const page = source.addPage('Cover')
    const frame = source.createNode('FRAME', page.id, { name: 'Hero', width: 320, height: 200 })
    source.createNode('RECTANGLE', frame.id, { name: 'Badge', x: 12, y: 8 })
    const room = new Y.Doc()
    graphSync(room, headlessEditor(source)).syncAllNodesToYjs()

    // What a relay stores, read back by something that never saw the editor.
    const graph = readRoom(room)

    const cover = graph.getPages().find((candidate) => candidate.name === 'Cover')
    expect(cover?.id).toBe(page.id)
    const hero = graph.getNode(frame.id)
    expect(hero).toMatchObject({ name: 'Hero', width: 320, height: 200, parentId: page.id })
    expect(graph.getChildren(frame.id).map((child) => child.name)).toEqual(['Badge'])
  })
})

/**
 * An editor of a file with a page whose one layer, `Brand`, loads only when asked, as a `.fig`
 * opened in the app keeps its pages. Every copy names the file's layers alike; layers added in a
 * copy take IDs the file never has.
 */
function fileEditor(): RoomEditor & { loads: string[] } {
  let next = 0
  const graph = new SceneGraph(() => `0:${++next}`)
  const [cover] = graph.getPages()
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const internal = graph.createNode('CANVAS', graph.rootId, {
    name: 'Internal',
    internalOnly: true
  })
  const brandId = `0:${++next}`
  const pending = new Set([internal.id])
  const handlers = new Map<string, Set<(...args: never[]) => void>>()
  const emit = (event: string, ...args: unknown[]) => {
    for (const handler of handlers.get(event) ?? []) Reflect.apply(handler, undefined, args)
  }
  graph.onNodeEvents({
    created: (...args) => emit('node:created', ...args),
    updated: (...args) => emit('node:updated', ...args),
    deleted: (...args) => emit('node:deleted', ...args),
    reparented: (...args) => emit('node:reparented', ...args),
    reordered: (...args) => emit('node:reordered', ...args)
  })
  const loads: string[] = []
  return {
    graph,
    loads,
    isReadOnly: () => false,
    onEditorEvent(event: string, handler: (...args: never[]) => void) {
      const set = handlers.get(event) ?? new Set()
      handlers.set(event, set)
      set.add(handler)
      return () => set.delete(handler)
    },
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined,
    isPagePending: (pageId) => pending.has(pageId),
    isLayerPending: (nodeId) => nodeId === brandId && !graph.getNode(nodeId),
    async loadPage(pageId) {
      loads.push(pageId)
      emit('page:loading', pageId)
      graph.applyImportedStateDuring(() =>
        graph.createNodeWithId(brandId, 'RECTANGLE', internal.id, { name: 'Brand' })
      )
      pending.delete(pageId)
      emit('page:loaded', pageId)
    },
    adoptChanges: (apply) => apply(),
    currentPageId: cover.id,
    switchPage: async () => undefined,
    documentName: 'Kit',
    setDocumentName: () => undefined,
    onDocumentRenamed: () => () => undefined
  }
}

function internalPage(editor: RoomEditor): string {
  const internal = editor.graph.getPages(true).find((page) => page.internalOnly)
  if (!internal) throw new Error('Expected the internal page')
  return internal.id
}

function internalLayers(editor: RoomEditor): string[] {
  return editor.graph
    .getChildren(internalPage(editor))
    .map((layer) => layer.name)
    .toSorted()
}

type FileEditor = ReturnType<typeof fileEditor>

/** Two editors of the file in one room, the first sharing it. */
async function inRoom(
  run: (first: FileEditor, second: FileEditor, settle: () => Promise<void>) => Promise<void>
) {
  const rooms = createMemoryRooms()
  const first = fileEditor()
  const second = fileEditor()
  const [sharer, joiner] = [first, second].map((editor) =>
    openCollabRoom({ roomId: 'room', editor, joinRoom: rooms.join, holdsDocument: true })
  )
  try {
    sharer.shareDocument()
    await rooms.settle()
    await run(first, second, rooms.settle)
  } finally {
    sharer.dispose()
    joiner.dispose()
  }
}

describe('room layers on a page the editor has not loaded', () => {
  test('join at once when the file does not have them', async () => {
    await inRoom(async (first, second, settle) => {
      first.graph.createNode('RECTANGLE', internalPage(first), { name: 'Accent' })
      await settle()

      expect(second.loads).toEqual([])
      expect(internalLayers(second)).toEqual(['Accent'])
    })
  })

  test('wait for the page, which loads once a peer changes them', async () => {
    await inRoom(async (first, second, settle) => {
      const internal = internalPage(first)
      await first.loadPage?.(internal)
      await settle()
      // The first peer's load put the file's layer in the room as the file has it.
      expect(second.loads).toEqual([])
      expect(internalLayers(second)).toEqual([])

      const [brand] = first.graph.getChildren(internal)
      first.graph.updateNode(brand.id, { name: 'Primary' })
      await settle()
      first.graph.updateNode(brand.id, { opacity: 0.5 })
      await settle()
      expect(second.loads).toEqual([internal])
      expect(internalLayers(second)).toEqual(['Primary'])
    })
  })
})

function importedSource(): SourceMetadata {
  const source = createDefaultSourceMetadata()
  return {
    ...source,
    format: 'fig',
    id: '1:2',
    orderKey: '!',
    fig: {
      ...source.fig,
      rawSize: { x: 80, y: 20 },
      rawNodeFields: { fontName: { family: 'Inter', style: 'Regular' } },
      symbolOverrides: [{ id: 'override' }]
    }
  }
}

function importedGlyphs(): DerivedTextGlyph[] {
  return [{ commandsBlob: Uint8Array.from([1, 2, 3, 4]), x: 0, y: 12, fontSize: 12 }]
}

describe('Figma metadata in a stored document’s room', () => {
  async function storedPeers(
    run: (context: {
      first: FileEditor
      second: FileEditor
      rooms: [CollabRoom, CollabRoom]
      settle: () => Promise<void>
    }) => Promise<void>,
    holdsDocument = true
  ) {
    const transport = createMemoryRooms()
    const first = fileEditor()
    const second = fileEditor()
    for (const editor of [first, second]) {
      editor.graph.createNodeWithId('text:imported', 'TEXT', editor.graph.getPages()[0].id, {
        text: 'Hello',
        source: importedSource(),
        derivedTextGlyphs: importedGlyphs()
      })
    }
    const a = openCollabRoom({
      roomId: 'metadata',
      editor: first,
      joinRoom: transport.join,
      holdsDocument
    })
    const b = openCollabRoom({
      roomId: 'metadata',
      editor: second,
      joinRoom: transport.join,
      holdsDocument
    })
    try {
      a.shareDocument()
      await transport.settle()
      await run({ first, second, rooms: [a, b], settle: transport.settle })
    } finally {
      a.dispose()
      b.dispose()
    }
  }

  test('leaves the file’s metadata and glyphs out of the room and keeps each peer’s copy', async () => {
    await storedPeers(async ({ first, second, rooms, settle }) => {
      const layer = expectDefined(
        rooms[0].ydoc.getMap<Y.Map<unknown>>('nodes').get('text:imported')
      )
      expect(layer.get('source')).toMatchObject({ format: 'fig', id: '1:2', orderKey: '!' })
      expect(layer.get('source')).not.toHaveProperty('fig')
      expect(layer.has('derivedTextGlyphs')).toBe(false)
      expect(rooms[0].ydoc.getMap('glyphs').size).toBe(0)

      first.graph.updateNode('text:imported', { opacity: 0.5 })
      await settle()
      const received = expectDefined(second.graph.getNode('text:imported') ?? undefined)
      expect(received.opacity).toBe(0.5)
      expect(received.source.fig).toEqual(importedSource().fig)
      expect(received.derivedTextGlyphs).toEqual(importedGlyphs())

      second.graph.updateNode('text:imported', { text: 'World' })
      await settle()
      expect(
        expectDefined(first.graph.getNode('text:imported') ?? undefined).derivedTextGlyphs
      ).toBeNull()
      expect(layer.get('source')).not.toHaveProperty('fig')
    })
  })

  test('sends the metadata of a layer a peer adds, which the other peers’ files do not hold', async () => {
    await storedPeers(async ({ first, second, rooms, settle }) => {
      const added = first.graph.createNode('TEXT', first.graph.getPages()[0].id, {
        text: 'Pasted',
        source: importedSource(),
        derivedTextGlyphs: importedGlyphs()
      })
      await settle()
      const received = expectDefined(second.graph.getNode(added.id) ?? undefined)
      expect(received.source.fig).toEqual(importedSource().fig)
      expect(received.derivedTextGlyphs).toEqual(importedGlyphs())

      second.graph.updateNode(added.id, { name: 'Changed by peer' })
      await settle()
      const layer = expectDefined(rooms[0].ydoc.getMap<Y.Map<unknown>>('nodes').get(added.id))
      expect(decodeNodeFromYjs(layer).source?.fig).toEqual(importedSource().fig)
    })
  })

  test('still sends the metadata to a peer that joins a peer-to-peer room without the file', async () => {
    const transport = createMemoryRooms()
    const first = fileEditor()
    first.graph.createNodeWithId('text:imported', 'TEXT', first.graph.getPages()[0].id, {
      text: 'Hello',
      source: importedSource(),
      derivedTextGlyphs: importedGlyphs()
    })
    const second = fileEditor()
    const a = openCollabRoom({ roomId: 'p2p', editor: first, joinRoom: transport.join })
    const b = openCollabRoom({ roomId: 'p2p', editor: second, joinRoom: transport.join })
    try {
      a.shareDocument()
      await transport.settle()
      const received = expectDefined(second.graph.getNode('text:imported') ?? undefined)
      expect(received.source.fig).toEqual(importedSource().fig)
      expect(received.derivedTextGlyphs).toEqual(importedGlyphs())
    } finally {
      a.dispose()
      b.dispose()
    }
  })
})

describe('waiting for room changes before saving', () => {
  test('waits for a changed page to load and leaves pages another peer only opened unloaded', async () => {
    const transport = createMemoryRooms()
    const first = fileEditor()
    const second = fileEditor()
    const gate = createDeferred<null>()
    const load = second.loadPage
    second.loadPage = async (pageId) => {
      await gate.promise
      await load?.(pageId)
    }
    const a = openCollabRoom({
      roomId: 'save',
      editor: first,
      joinRoom: transport.join,
      holdsDocument: true
    })
    const b = openCollabRoom({
      roomId: 'save',
      editor: second,
      joinRoom: transport.join,
      holdsDocument: true
    })
    try {
      a.shareDocument()
      await transport.settle()
      const internal = internalPage(first)
      await first.loadPage?.(internal)
      await transport.settle()
      await b.settlePages()
      expect(second.loads).toEqual([])
      expect(internalLayers(second)).toEqual([])

      const brand = expectDefined(first.graph.getChildren(internal)[0])
      first.graph.updateNode(brand.id, { name: 'Primary' })
      await transport.settle()
      let saved = false
      const waiting = b.settlePages().then(() => {
        saved = true
        return saved
      })
      await transport.settle()
      expect(saved).toBe(false)
      gate.resolve(null)
      await waiting
      expect(internalLayers(second)).toEqual(['Primary'])
    } finally {
      gate.resolve(null)
      a.dispose()
      b.dispose()
    }
  })

  test('fails when a page with a collaborator’s change cannot load', async () => {
    const transport = createMemoryRooms()
    const first = fileEditor()
    const second = fileEditor()
    second.loadPage = async () => {
      throw new Error('Page unavailable')
    }
    const a = openCollabRoom({
      roomId: 'failed-save',
      editor: first,
      joinRoom: transport.join,
      holdsDocument: true
    })
    const b = openCollabRoom({
      roomId: 'failed-save',
      editor: second,
      joinRoom: transport.join,
      holdsDocument: true
    })
    const errors = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      a.shareDocument()
      await transport.settle()
      const internal = internalPage(first)
      await first.loadPage?.(internal)
      await transport.settle()
      const brand = expectDefined(first.graph.getChildren(internal)[0])
      first.graph.updateNode(brand.id, { name: 'Primary' })
      await transport.settle()
      await expect(b.settlePages()).rejects.toThrow()
    } finally {
      errors.mockRestore()
      a.dispose()
      b.dispose()
    }
  })
})
