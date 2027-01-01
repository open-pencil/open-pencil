import { difference, isEqual, pick } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordEdit } from '#core/editor/history/edit'
import { refitBooleansAroundLayers } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'
import { restoredHuggedSize } from '#core/layout/apply'

export interface NodePreview {
  readonly closed: boolean
  update: (id: string, changes: Partial<SceneNode>) => void
  updateWith: (ids: readonly string[], write: () => void) => void
  reset: () => void
  commit: () => void
  cancel: () => void
}

/** One owned numeric/property edit, including every node changed by its layout. */
export function createNodePreviewActions(
  ctx: EditorContext,
  updateNode: (id: string, changes: Partial<SceneNode>) => void
) {
  let current: NodePreview | null = null

  function cancelNodePreviews() {
    current?.cancel()
  }

  function beginNodePreview(label = 'Update'): NodePreview {
    cancelNodePreviews()
    const graph = ctx.graph
    const originals = new Map<string, Partial<SceneNode>>()
    const targets = new Set<string>()
    const layoutOnly = new Set<string>()
    const marksAdded = new Map<string, Set<string>>()
    let closed = false
    let endInteraction: (() => void) | undefined
    const subscriptions: Array<() => void> = []

    function capture(node: SceneNode, changes: Partial<SceneNode>) {
      if (!originals.has(node.id) && graph.isApplyingLayout) layoutOnly.add(node.id)
      if (!graph.isApplyingLayout) {
        layoutOnly.delete(node.id)
        markEdited(node, changes)
      }
      const previous = originals.get(node.id) ?? {}
      const keys = (Object.keys(changes) as (keyof SceneNode)[]).filter(
        (key) => !Object.hasOwn(previous, key)
      )
      if (keys.length) Object.assign(previous, structuredClone(pick(node, keys)))
      originals.set(node.id, previous)
    }

    // Fields count as edited while previewed, as a committed edit marks them, so the preview's
    // own layout stops keeping geometry a file saved; cancel takes the marks back.
    function markEdited(node: SceneNode, changes: Partial<SceneNode>) {
      if (graph.isPreservingSourceMetadata) return
      const marked = node.source.editedFields
      const added = difference(Object.keys(changes), marked)
      if (added.length === 0) return
      marksAdded.set(node.id, new Set([...(marksAdded.get(node.id) ?? []), ...added]))
      node.source.editedFields = [...marked, ...added]
    }

    /** Takes back the preview's own marks; other writers' marks made meanwhile stay. */
    function restoreEditedMarks() {
      for (const [id, added] of marksAdded) {
        const node = graph.getNode(id)
        if (node) {
          node.source.editedFields = node.source.editedFields.filter((field) => !added.has(field))
        }
      }
      marksAdded.clear()
    }

    /**
     * A change someone else makes to a previewed field, such as a collaborator's, is what the
     * preview starts from now: cancel and undo go back to it, not past it.
     */
    function rebase(id: string, changes: Partial<SceneNode>) {
      const previous = originals.get(id)
      const node = graph.getNode(id)
      if (!previous || !node || graph.isApplyingLayout) return
      const keys = (Object.keys(changes) as (keyof SceneNode)[]).filter((key) =>
        Object.hasOwn(previous, key)
      )
      Object.assign(previous, structuredClone(pick(node, keys)))
      for (const key of keys) marksAdded.get(id)?.delete(key)
    }

    function restoreOriginals() {
      for (const [id, previous] of originals) {
        graph.updateNodePreview(id, structuredClone(previous))
      }
      restoreEditedMarks()
    }

    function close() {
      closed = true
      for (const stop of subscriptions) stop()
      endInteraction?.()
      if (current === preview) current = null
    }

    const preview: NodePreview = {
      get closed() {
        return closed
      },
      update(id, changes) {
        preview.updateWith([id], () => updateNode(id, changes))
      },
      updateWith(ids, write) {
        const present = ids.filter((id) => graph.getNode(id))
        if (closed || graph !== ctx.graph || present.length === 0) {
          return
        }
        for (const id of present) {
          targets.add(id)
        }
        endInteraction ??= ctx.beginInteractiveEdit()
        try {
          for (const id of present) {
            assertNodeEditable(graph, id)
          }
          graph.runPreviewUpdates(write, capture)
          ctx.requestRepaint()
        } catch (error) {
          preview.cancel()
          throw error
        }
      },
      commit() {
        if (closed) return
        try {
          for (const id of targets) assertNodeEditable(graph, id)
        } catch (error) {
          preview.cancel()
          throw error
        }
        const edits: Array<{ id: string; before: Partial<SceneNode>; after: Partial<SceneNode> }> =
          []
        for (const [id, before] of originals) {
          const node = graph.getNode(id)
          if (!node) continue
          const after = structuredClone(pick(node, Object.keys(before) as (keyof SceneNode)[]))
          if (!isEqual(before, after)) edits.push({ id, before, after })
        }
        close()
        // The recorded edit marks its fields itself, so undo takes the marks back with the values.
        restoreEditedMarks()
        if (edits.length === 0) {
          if (originals.size) ctx.requestRender()
          return
        }
        // Back to what the layers held, so the commit reports each to graph observers before it
        // changes them, as the other previews do; otherwise a saved .fig sees no change.
        for (const edit of edits) graph.updateNodePreview(edit.id, structuredClone(edit.before))
        // Published as one recorded edit, the complete preview delta, including layout children
        // and implicit edits.
        recordEdit(ctx, { label, selection: 'keep' }, () => {
          for (const edit of edits) {
            const update = () => graph.updateNode(edit.id, structuredClone(edit.after))
            if (!layoutOnly.has(edit.id)) {
              update()
              continue
            }
            graph.withLayoutMutations(update)
            // A size layout gave a frame comes back with the places it gave the frame's layers.
            const node = graph.getNode(edit.id)
            if (node) restoredHuggedSize(node)
          }
          refitBooleansAroundLayers(ctx, targets)
        })
        ctx.requestRender()
      },
      reset() {
        if (closed) {
          return
        }
        restoreOriginals()
        if (originals.size) {
          ctx.requestRepaint()
        }
      },
      cancel() {
        if (closed) return
        close()
        restoreOriginals()
        // Reconcile retained/tiled resources once; cancellation publishes no committed node edits.
        if (originals.size) ctx.requestRender()
      }
    }
    for (const event of ['selection:changed', 'page:changed', 'graph:replaced'] as const) {
      subscriptions.push(ctx.onEditorEvent(event, preview.cancel))
    }
    subscriptions.push(
      ctx.onEditorEvent('node:updated', rebase),
      ctx.onEditorEvent('node:deleted', (id) => {
        if (targets.has(id) || originals.has(id)) preview.cancel()
      })
    )
    current = preview
    return preview
  }

  return { beginNodePreview, cancelNodePreviews }
}
