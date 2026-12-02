import type { SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

import type { EditorContext } from '#core/editor/types'
import { redrawEmbed, specEmbedsByTarget } from '#core/specs/embed'

/** How long a node block waits after a change to the layer it copies, so a drag copies once. */
const EMBED_SYNC_DELAY_MS = 120

/** Fields of the copied layer itself that leave its copy as it was: where it sits on its page. */
const PLACEMENT: ReadonlySet<string> = new Set(['x', 'y'])

/**
 * Keeps spec node blocks in step with the layers they copy: a change to such a layer, or to any
 * layer it holds, draws its node blocks again a moment later, outside undo. A collaborator's
 * change arrives with the copies their editor drew, so it draws none again.
 */
export function createSpecEmbedSync(ctx: EditorContext) {
  /** Layers changed since the last flush, and the fields each changed; `null` for all of it. */
  const changed = new Map<string, Set<string> | null>()
  let timer: ReturnType<typeof setTimeout> | null = null

  /** The layers from `id` up to the page: a change to any of them may change what a copy shows. */
  function lineage(id: string): SceneNode[] {
    const layers: SceneNode[] = []
    for (
      let at = ctx.graph.getNode(id);
      at;
      at = at.parentId ? ctx.graph.getNode(at.parentId) : undefined
    )
      layers.push(at)
    return layers
  }

  /** The node blocks the changed layers call for, found with one pass over the document. */
  function dueFrames(): SceneNode[] {
    const index = specEmbedsByTarget(ctx.graph)
    if (index.size === 0) return []
    const due = new Map<string, SceneNode>()
    for (const [id, fields] of changed) {
      const moved = fields !== null && [...fields].every((field) => PLACEMENT.has(field))
      // A copied layer deleted or changed calls for its blocks; one only moved does not.
      if (!moved) for (const frame of index.get(id) ?? []) due.set(frame.id, frame)
      const layers = lineage(id)
      const self = layers.at(0)
      // A block whose width the spec changed is drawn again to fit it.
      if (self && readSpecBlock(self)?.target && fields?.has('width')) due.set(self.id, self)
      // A copy changes as it is drawn, which draws nothing again.
      if (layers.some((layer) => readSpecBlock(layer)?.target)) continue
      for (const layer of layers.slice(1)) {
        for (const frame of index.get(layer.id) ?? []) due.set(frame.id, frame)
      }
    }
    return [...due.values()]
  }

  function flush() {
    timer = null
    const graph = ctx.graph
    const frames = dueFrames()
    changed.clear()
    const specs = new Set<string>()
    graph.runOutsideEdits(() => {
      for (const frame of frames) {
        if (redrawEmbed(graph, frame) && frame.parentId) specs.add(frame.parentId)
      }
    })
    for (const spec of specs) ctx.runLayoutForNode(spec)
    if (specs.size > 0) ctx.requestRender()
  }

  /** Notes a changed layer; a burst of changes is looked at once, a moment after it ends. */
  function note(id: string, fields?: readonly string[]) {
    if (ctx.graph.isApplyingPeerChanges) return
    const before = changed.has(id) ? changed.get(id) : new Set<string>()
    changed.set(id, before && fields ? new Set([...before, ...fields]) : null)
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(flush, EMBED_SYNC_DELAY_MS)
  }

  ctx.onEditorEvent('node:updated', (id, changes) => note(id, Object.keys(changes)))
  ctx.onEditorEvent('node:created', (node) => note(node.id))
  ctx.onEditorEvent('node:deleted', (id, parentId) => {
    note(id)
    if (parentId) note(parentId)
  })
  ctx.onEditorEvent('node:reparented', (nodeId, oldParentId) => {
    if (oldParentId) note(oldParentId)
    note(nodeId)
  })
}
