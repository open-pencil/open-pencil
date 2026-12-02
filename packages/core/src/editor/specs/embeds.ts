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
  let graph = ctx.graph
  let embeds: Map<string, SceneNode[]> | null = null
  const due = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null

  function embedsByTarget(): Map<string, SceneNode[]> {
    if (graph !== ctx.graph) {
      graph = ctx.graph
      embeds = null
      due.clear()
    }
    embeds ??= specEmbedsByTarget(graph)
    return embeds
  }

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

  function flush() {
    timer = null
    const drawn = ctx.graph
    const frames = [...due].flatMap((id) => drawn.getNode(id) ?? [])
    due.clear()
    const specs = new Set<string>()
    drawn.runOutsideEdits(() => {
      for (const frame of frames) {
        if (redrawEmbed(drawn, frame) && frame.parentId) specs.add(frame.parentId)
      }
    })
    for (const spec of specs) ctx.runLayoutForNode(spec)
    if (specs.size > 0) ctx.requestRender()
  }

  function changed(id: string, fields?: readonly string[]) {
    if (ctx.graph.isApplyingPeerChanges) return
    const layers = lineage(id)
    // A copy changes as it is drawn, which draws nothing again.
    if (layers.some((layer) => readSpecBlock(layer)?.target)) return
    const index = embedsByTarget()
    const moved = fields?.every((field) => PLACEMENT.has(field)) === true
    for (const [depth, layer] of layers.entries()) {
      // Moving the copied layer itself leaves its copy as it was; moving a layer it holds does not.
      if (depth === 0 && moved) continue
      for (const frame of index.get(layer.id) ?? []) due.add(frame.id)
    }
    if (due.size > 0 && timer === null) timer = setTimeout(flush, EMBED_SYNC_DELAY_MS)
  }

  ctx.onEditorEvent('node:updated', (id, changes) => {
    // A block marked or drawn as a node block changes which layers are copied.
    if ('pluginData' in changes) embeds = null
    changed(id, Object.keys(changes))
  })
  ctx.onEditorEvent('node:created', (node) => {
    embeds = null
    changed(node.id)
  })
  ctx.onEditorEvent('node:deleted', (_id, parentId) => {
    embeds = null
    if (parentId) changed(parentId)
  })
  ctx.onEditorEvent('node:reparented', (nodeId, oldParentId) => {
    if (oldParentId) changed(oldParentId)
    changed(nodeId)
  })
}
