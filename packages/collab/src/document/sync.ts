import { isEqual, isPlainObject, keyBy } from 'es-toolkit'
import * as v from 'valibot'
import type * as Y from 'yjs'

import type {
  CommentReply,
  CommentThread,
  ColorProfile,
  DocumentKind,
  EnabledLibraryBinding,
  PluginDataEntry
} from '@open-pencil/scene-graph'
import { colorProfileSchema } from '@open-pencil/scene-graph/color'
import { commentThreadsSchema } from '@open-pencil/scene-graph/comments'
import { enabledLibraryBindingSchema } from '@open-pencil/scene-graph/libraries'
import {
  isPluginDataEntry,
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'
import { compareCodeUnits } from '@open-pencil/std/strings'

import type { CollabEditor } from '../editor'
import { changedIds, writeChanges, type YRecords } from '../records'
import { readRoot, type YMeta } from '../shared-tree/fields'
import { readPageItems, writePageItems } from './page-items'

const { comments, pageFolders } = OPEN_PENCIL_PLUGIN_DATA
const COLOR_SPACE_KEY = 'colorSpace'
const KIND_KEY = 'documentKind'
/** A thread's replies are a map of their own by id, so replies written at once all stay. */
const BY_REPLY = new Set(['replies'])

/** Plugin data of one plugin and key on the document node; a key may hold several values. */
type EntryRecord = { pluginId: string; key: string; values: string[] }
type ThreadRecord = Omit<CommentThread, 'replies'> & { replies: Record<string, CommentReply> }

const entryRecordSchema = v.object({
  pluginId: v.string(),
  key: v.string(),
  values: v.array(v.string())
})
const kindSchema = v.picklist(['design', 'board', 'slides'] satisfies DocumentKind[])

/**
 * The room's maps for what the document holds outside its layers: the document node's plugin
 * data by plugin and key, page tree items, comment threads and libraries by id, and settings,
 * such as the color space and whether it is a design or a board, by name.
 */
export type YDocumentData = {
  pageItems: YRecords
  entries: YRecords
  threads: YRecords
  libraries: YRecords
  settings: Y.Map<unknown>
}

export function roomDocumentData(ydoc: Y.Doc): YDocumentData {
  return {
    pageItems: ydoc.getMap('pageItems'),
    entries: ydoc.getMap('documentEntries'),
    threads: ydoc.getMap('commentThreads'),
    libraries: ydoc.getMap('libraries'),
    settings: ydoc.getMap('documentSettings')
  }
}

type DocumentData = DocumentNodeData & {
  libraries: Map<string, EnabledLibraryBinding>
  colorSpace: ColorProfile | undefined
  kind: DocumentKind | undefined
}

/** The document node's plugin data as the room keeps it: entries by key, page items and threads by id. */
type DocumentNodeData = {
  pageItems: ReturnType<typeof readPageItems>
  entries: Map<string, EntryRecord>
  threads: Map<string, ThreadRecord>
}

const entryId = (pluginId: string, key: string) => JSON.stringify([pluginId, key])

function threadRecord(thread: CommentThread): ThreadRecord {
  return { ...thread, replies: keyBy(thread.replies, (reply) => reply.id) }
}

/** A thread the room holds, read as files are; one that cannot be read is left out. */
function readThread(value: unknown): CommentThread | undefined {
  if (!isPlainObject(value)) return undefined
  const replies = isPlainObject(value.replies) ? Object.values(value.replies) : []
  const parsed = v.safeParse(commentThreadsSchema, [{ ...value, replies }])
  const thread = parsed.success ? parsed.output[0] : undefined
  return thread && { ...thread, replies: thread.replies.toSorted(byCreatedAt) }
}

function byCreatedAt(first: CommentReply, second: CommentReply): number {
  return compareCodeUnits(first.createdAt, second.createdAt)
}

/** The document node's plugin data split as the room keeps it. */
function documentNodeData(pluginData: readonly PluginDataEntry[]): DocumentNodeData {
  const entries = new Map<string, EntryRecord>()
  for (const entry of pluginData) {
    if (isPluginDataEntry(entry, comments) || isPluginDataEntry(entry, pageFolders)) continue
    const id = entryId(entry.pluginId, entry.key)
    const record = entries.get(id) ?? { pluginId: entry.pluginId, key: entry.key, values: [] }
    record.values.push(entry.value)
    entries.set(id, record)
  }
  const threads = readPluginData(pluginData, comments) ?? []
  return {
    pageItems: readPluginData(pluginData, pageFolders) ?? [],
    entries,
    threads: new Map(threads.map((thread) => [thread.id, threadRecord(thread)]))
  }
}

/** What the document holds that the room shares outside its layers. */
function readDocumentData(
  editor: CollabEditor,
  roomPages: YRecords,
  deletedPage?: string
): DocumentData {
  const { graph } = editor
  const data = documentNodeData(graph.getNode(graph.rootId)?.pluginData ?? [])
  // Seed each page before people start grouping. Creating the same nested Y.Map on two
  // peers would make one peer's entire page record replace the other's.
  const remaining = new Set(graph.getPages().map((page) => page.id))
  data.pageItems = data.pageItems.filter(
    // A folder assignment may arrive before the canvas. Only an explicit local deletion
    // should discard a reference still present in the room.
    (item) =>
      item.name !== undefined ||
      remaining.delete(item.id) ||
      (item.id !== deletedPage && roomPages.has(item.id))
  )
  for (const id of remaining) data.pageItems.push({ id, parentId: null })
  return {
    ...data,
    libraries: structuredClone(graph.enabledLibraries),
    colorSpace: graph.documentColorSpace,
    kind: graph.documentKind
  }
}

function pluginDataOf(data: DocumentData): PluginDataEntry[] {
  const entries = [...data.entries.values()]
    .toSorted((first, second) =>
      compareCodeUnits(entryId(first.pluginId, first.key), entryId(second.pluginId, second.key))
    )
    .flatMap(({ pluginId, key, values }) => values.map((value) => ({ pluginId, key, value })))
  const threads = [...data.threads.values()].flatMap((record) => readThread(record) ?? [])
  const withThreads = withPluginData(entries, comments, threads.length > 0 ? threads : undefined)
  return withPluginData(
    withThreads,
    pageFolders,
    data.pageItems.some((item) => item.name !== undefined) ? data.pageItems : undefined
  )
}

/** Takes the room's records with `ids`, or all of them, into `target`. */
function takeRecords<T>(
  records: YRecords,
  target: Map<string, T>,
  read: (value: unknown) => T | undefined,
  ids?: ReadonlySet<string>
): void {
  for (const id of ids ?? new Set([...records.keys(), ...target.keys()])) {
    const value = read(records.get(id)?.toJSON())
    if (value === undefined) target.delete(id)
    else target.set(id, value)
  }
}

const readEntry = (value: unknown) => {
  const parsed = v.safeParse(entryRecordSchema, value)
  return parsed.success ? parsed.output : undefined
}
const readBinding = (value: unknown) => {
  const parsed = v.safeParse(enabledLibraryBindingSchema, value)
  return parsed.success ? parsed.output : undefined
}
const readThreadRecord = (value: unknown) => {
  const thread = readThread(value)
  return thread && threadRecord(thread)
}

/**
 * Keeps what the document holds outside its layers in step with the room: the document node's
 * plugin data, which holds the review statuses and file settings, entry by entry; comment
 * threads one by one with their replies by id, so people commenting at once all keep theirs;
 * the libraries it uses; and its color space. A viewer receives these and sends none.
 *
 * Without `comments`, the threads stay out of the room, as where a server keeps them: each peer's
 * document keeps the threads it has, and the room neither sends nor replaces them.
 */
export function bindDocumentSync({
  editor,
  ydoc,
  data,
  meta,
  comments: syncsComments = true
}: {
  editor: CollabEditor
  ydoc: Y.Doc
  data: YDocumentData
  meta: YMeta
  comments?: boolean
}) {
  // What the room holds as this peer last wrote or read it, so only what changed since is sent.
  let sent = readDocumentData(editor, data.pageItems)
  /** Set while the room's data is applied, so applying it is not sent back. */
  let receiving = false
  /** The root the room's document data was last taken in whole for. */
  let followedRoot: string | null = null

  function send(deletedPage?: string) {
    // A joining tab's own document is not the room's until it follows the room.
    if (receiving || editor.isReadOnly() || !holdsRoomRoot()) return
    write(deletedPage)
  }

  function write(deletedPage?: string) {
    const next = readDocumentData(editor, data.pageItems, deletedPage)
    const restoredPages = ydoc.transact(() => {
      const restored =
        !isEqual(next.pageItems, sent.pageItems) &&
        writePageItems(data.pageItems, next.pageItems, deletedPage)
      writeChanges(data.entries, next.entries, sent.entries)
      if (syncsComments) {
        writeChanges(data.threads, next.threads, sent.threads, { nested: BY_REPLY })
      }
      writeChanges(data.libraries, next.libraries, sent.libraries)
      if (next.colorSpace !== sent.colorSpace) data.settings.set(COLOR_SPACE_KEY, next.colorSpace)
      if (next.kind !== sent.kind) data.settings.set(KIND_KEY, next.kind)
      return restored
    })
    sent = structuredClone(next)
    // Local transactions do not trigger receive. Restore the pending placements here too.
    if (restoredPages) receive({ pageItems: true })
  }

  /** Whether this tab shows the room's document, so its document node is the room's. */
  function holdsRoomRoot(): boolean {
    const rootId = readRoot(meta)
    return rootId !== undefined && rootId === editor.graph.rootId
  }

  /**
   * Applies the room's records to the document; with no ids, all of them. They count as sent
   * before the document changes, so the change is not sent back.
   */
  function receive(ids?: {
    pageItems?: true
    entries?: ReadonlySet<string>
    threads?: ReadonlySet<string>
    libraries?: ReadonlySet<string>
    settings?: true
  }) {
    const next = readDocumentData(editor, data.pageItems)
    if (!ids || ids.pageItems) next.pageItems = readPageItems(data.pageItems)
    if (!ids || ids.entries) takeRecords(data.entries, next.entries, readEntry, ids?.entries)
    if (syncsComments && (!ids || ids.threads)) {
      takeRecords(data.threads, next.threads, readThreadRecord, ids?.threads)
    }
    if (!ids || ids.libraries) {
      takeRecords(data.libraries, next.libraries, readBinding, ids?.libraries)
    }
    if (!ids || ids.settings) {
      const colorSpace = v.safeParse(colorProfileSchema, data.settings.get(COLOR_SPACE_KEY))
      if (colorSpace.success) next.colorSpace = colorSpace.output
      const kind = v.safeParse(kindSchema, data.settings.get(KIND_KEY))
      if (kind.success) next.kind = kind.output
    }
    sent = structuredClone(next)
    receiving = true
    try {
      editor.graph.applyPeerChangesDuring(() => apply(next))
    } finally {
      receiving = false
    }
  }

  /**
   * Writes what the room holds into the document. Peers' settings go straight to the graph, as
   * peers' layers do, so a viewer, whose editor refuses edits, takes them too.
   */
  function apply(next: DocumentData) {
    const { graph } = editor
    const root = graph.getNode(graph.rootId)
    const pluginData = pluginDataOf(next)
    if (root && !isEqual(root.pluginData, pluginData)) graph.updateNode(root.id, { pluginData })
    const libraries = !isEqual(graph.enabledLibraries, next.libraries)
    if (libraries) graph.enabledLibraries = structuredClone(next.libraries)
    const colorSpace = next.colorSpace !== undefined && next.colorSpace !== graph.documentColorSpace
    if (next.colorSpace !== undefined) graph.documentColorSpace = next.colorSpace
    const kind = next.kind !== undefined && next.kind !== graph.documentKind
    if (next.kind !== undefined) graph.documentKind = next.kind
    if (libraries || colorSpace || kind) editor.refreshDocumentSettings()
  }

  /**
   * Once the tab shows the room's document, takes the room's document data in whole: the room
   * holds what its people changed since the document was saved.
   */
  function follow() {
    if (!holdsRoomRoot() || followedRoot === editor.graph.rootId) return
    followedRoot = editor.graph.rootId
    receive()
  }

  function observe(key: 'pageItems' | 'entries' | 'threads' | 'libraries') {
    const records = data[key]
    const handler = (events: Y.YEvent<Y.Map<unknown>>[], transaction: Y.Transaction) => {
      // This peer's own writes are already in its document; the room's document data reaches a
      // tab that shows another document when it follows the room.
      if (transaction.local || !holdsRoomRoot()) return
      receive(key === 'pageItems' ? { pageItems: true } : { [key]: changedIds(records, events) })
    }
    records.observeDeep(handler)
    return () => records.unobserveDeep(handler)
  }

  function onSettings(_event: Y.YMapEvent<unknown>, transaction: Y.Transaction) {
    if (transaction.local || !holdsRoomRoot()) return
    receive({ settings: true })
  }

  const stops = [
    observe('entries'),
    observe('pageItems'),
    ...(syncsComments ? [observe('threads')] : []),
    observe('libraries'),
    editor.onEditorEvent('node:created', (node) => {
      if (node.type === 'CANVAS' && !editor.graph.isApplyingPeerChanges) send()
    }),
    editor.onEditorEvent('node:reordered', (_id, parentId) => {
      if (parentId === editor.graph.rootId && !editor.graph.isApplyingPeerChanges) send()
    }),
    editor.onEditorEvent('node:deleted', (id) => {
      if (data.pageItems.has(id) && !editor.graph.isApplyingPeerChanges) send(id)
    }),
    editor.onEditorEvent('node:updated', (id, changes) => {
      if (id === editor.graph.rootId && 'pluginData' in changes) send()
    }),
    editor.onEditorEvent('document:libraries-changed', send),
    editor.onEditorEvent('document:color-space-changed', () => send()),
    editor.onEditorEvent('document:kind-changed', () => send())
  ]
  data.settings.observe(onSettings)

  return {
    /**
     * Writes everything, as Share does with the layers. It runs before Share claims the room's
     * root, and the sharing tab is the room's source, so it has nothing to follow.
     */
    share() {
      if (editor.isReadOnly()) return
      followedRoot = editor.graph.rootId
      sent = {
        pageItems: [],
        entries: new Map(),
        threads: new Map(),
        libraries: new Map(),
        colorSpace: undefined,
        kind: undefined
      }
      write()
    },
    follow,
    dispose() {
      for (const stop of stops) stop()
      data.settings.unobserve(onSettings)
    }
  }
}
