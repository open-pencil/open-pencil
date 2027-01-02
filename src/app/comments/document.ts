import { ref, shallowRef, watch, type Ref } from 'vue'

import type { CommentThread } from '@open-pencil/scene-graph'
import {
  commentAnchor,
  commentPosition,
  commentRegion,
  commentTimestamp as now,
  editCommentThread,
  hasNewerComments,
  mergeCommentThreads,
  readComments,
  writeComments
} from '@open-pencil/scene-graph/comments'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'

import type { MentionPerson } from './mentions/links'

/**
 * How a server keeps a document's comments, as Cloud does: whether this tab may write them,
 * which threads someone else wrote in since this account read them, and whom it may name.
 */
export type KeptComments = {
  canComment: boolean
  unread: ReadonlySet<string>
  markRead(threadId: string): void
  people(): Promise<readonly MentionPerson[]>
  /** Whether this tab may delete the thread, or one comment of it, as the server allows. */
  canDelete(threadId: string, commentId?: string): boolean
}

/** Documents whose comments a server keeps: its copy is the one to show. */
export const commentsKeptElsewhere = shallowRef<ReadonlyMap<EditorStore, KeptComments>>(new Map())

/**
 * Says a server keeps the document's comments, or no longer does. Its copy then replaces the
 * document's as it arrives, rather than being merged with what this session showed: what the
 * server refused or deleted must not come back.
 */
export function setCommentsKeptElsewhere(store: EditorStore, kept: KeptComments | null): void {
  const next = new Map(commentsKeptElsewhere.value)
  if (kept) next.set(store, kept)
  else next.delete(store)
  commentsKeptElsewhere.value = next
}

/**
 * The comments of whichever document `storeRef` holds: read from it, written to it, and kept in
 * step with collaborators and with the layers pins sit on. `onDocumentChange` runs when another
 * document's comments take their place.
 */
export function followDocumentComments(
  storeRef: Ref<EditorStore | undefined>,
  /**
   * Another document's comments show: `from` is the one left, when another tab came to the front
   * rather than the same tab's document being replaced.
   */
  onDocumentChange: (change: { from: EditorStore | null; to: EditorStore | null }) => void
) {
  const threads = ref<CommentThread[]>([])
  // Where each pinned thread's layer last put it, kept as layers change rather than as pins are
  // drawn, so a pin whose layer is deleted, even unseen, stays where the layer was.
  const lastSeen = new Map<string, Vector>()
  // The spec each thread pinned to a spec's block was in, which keeps the pin when the block goes.
  const lastSpec = new Map<string, string>()
  let bound: EditorStore | null = null
  let unsubscribe: (() => void) | null = null
  let reconcileQueued = false

  function rememberPositions() {
    if (!bound) return
    for (const thread of threads.value) {
      if (thread.deleted || !thread.nodeId || !bound.graph.getNode(thread.nodeId)) continue
      lastSeen.set(thread.id, commentPosition(bound.graph, thread))
      const parent = bound.graph.getNode(bound.graph.getNode(thread.nodeId)?.parentId ?? '')
      if (parent?.type === 'SPEC') lastSpec.set(thread.id, parent.id)
      else lastSpec.delete(thread.id)
    }
  }

  function show(next: CommentThread[]) {
    threads.value = next
    rememberPositions()
  }

  /**
   * The document's comments changed under this session. A collaborator's save replaces them
   * whole, so when two people comment at once one copy wins; whatever this session had that the
   * winning copy lacks is merged back in and written again.
   */
  function reconcile() {
    if (!bound) return
    const incoming = readComments(bound.graph)
    if (commentsKeptElsewhere.value.has(bound) || !hasNewerComments(threads.value, incoming)) {
      show(incoming)
      return
    }
    const merged = mergeCommentThreads(threads.value, incoming)
    writeComments(bound.graph, merged)
    show(merged)
  }

  function queueReconcile() {
    if (reconcileQueued) return
    reconcileQueued = true
    queueMicrotask(() => {
      reconcileQueued = false
      reconcile()
    })
  }

  /** Change the open document's comments, starting from what it holds now. */
  function mutate(change: (current: CommentThread[]) => CommentThread[]) {
    if (!bound) return
    const next = change(readComments(bound.graph))
    writeComments(bound.graph, next)
    show(next)
  }

  function update(id: string, edit: (thread: CommentThread) => CommentThread) {
    mutate((current) => editCommentThread(current, id, now(), edit))
  }

  /**
   * The layer a pin followed is gone: the pin stays where it was last seen, on the spec when the
   * layer was one of its blocks, else on the canvas.
   */
  function detachFromLayer(nodeId: string) {
    if (!bound || !threads.value.some((thread) => thread.nodeId === nodeId)) return
    const { graph } = bound
    mutate((current) =>
      current.map((thread) => {
        if (thread.nodeId !== nodeId) return thread
        const at = lastSeen.get(thread.id) ?? { x: thread.x, y: thread.y }
        const spec = graph.getNode(lastSpec.get(thread.id) ?? '')
        const absoluteRegion = thread.region ? commentRegion(graph, thread) : undefined
        const anchor = spec
          ? commentAnchor(graph, thread.pageId, at, spec)
          : { nodeId: null, x: at.x, y: at.y }
        const region = absoluteRegion
          ? {
              ...absoluteRegion,
              x: 'offsetX' in anchor ? anchor.offsetX : at.x,
              y: 'offsetY' in anchor ? anchor.offsetY : at.y
            }
          : undefined
        return { ...thread, ...anchor, ...(region ? { region } : {}), updatedAt: now() }
      })
    )
  }

  function replaceDocument(from: EditorStore | null = null) {
    lastSeen.clear()
    onDocumentChange({ from, to: bound })
    show(bound ? readComments(bound.graph) : [])
  }

  function bind(store: EditorStore | undefined) {
    if ((store ?? null) === bound) return
    unsubscribe?.()
    unsubscribe = null
    const from = bound
    bound = store ?? null
    replaceDocument(from)
    if (!store) return
    const stops = [
      // Comments change on the document node: here, from a collaborator, or by a tool.
      store.onEditorEvent('node:updated', (id) => {
        if (id === store.graph.rootId) queueReconcile()
        else rememberPositions()
      }),
      store.onEditorEvent('node:reparented', rememberPositions),
      // A collaboration room can bring its own document node, with its own comments.
      store.onEditorEvent('node:created', (node) => {
        if (node.parentId === null) queueMicrotask(() => show(readComments(store.graph)))
      }),
      store.onEditorEvent('node:deleted', (id) => queueMicrotask(() => detachFromLayer(id))),
      store.onEditorEvent('graph:replaced', () => replaceDocument())
    ]
    unsubscribe = () => {
      for (const stop of stops) stop()
    }
  }

  // Setting the active store retriggers it even when it is the same one, as panes take turns.
  watch(storeRef, bind, { immediate: true, flush: 'sync' })

  return {
    threads,
    /** The document comments are read from and written to now. */
    store: () => bound,
    mutate,
    update,
    pinPosition: (thread: CommentThread): Vector =>
      bound ? commentPosition(bound.graph, thread) : { x: thread.x, y: thread.y }
  }
}
