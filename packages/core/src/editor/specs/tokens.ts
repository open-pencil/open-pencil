import type { SceneGraph } from '@open-pencil/scene-graph'

import type { EditorContext } from '#core/editor/types'
import { redrawSpecTokens } from '#core/specs'

/**
 * Keeps the tokens specs show in step with their variables: a variable or collection changing,
 * by editing, undo, a script, or a collaborator, draws the tokens again once the burst of changes
 * settles. The values are derived, so they are drawn outside every edit and take no undo step;
 * the text being typed into is left alone until the next change.
 */
export function createSpecTokenSync(ctx: EditorContext) {
  /** The graph a redraw is queued for, so a replaced document's queued pass never blocks the next. */
  let scheduled: SceneGraph | null = null

  async function redraw(graph: SceneGraph) {
    if (scheduled === graph) scheduled = null
    if (ctx.graph !== graph) return
    const specs = [...graph.getAllNodes()].filter((node) => node.type === 'SPEC')
    if (specs.length === 0) return
    const editing = ctx.state.editingTextId
    const changed = await redrawSpecTokens(graph, specs, {
      skip: new Set(editing ? [editing] : []),
      write: (draw) => graph.runOutsideEdits(draw)
    })
    if (ctx.graph !== graph || changed.length === 0) return
    graph.runOutsideEdits(() => {
      for (const spec of changed) ctx.runLayoutForNode(spec.id)
    })
    ctx.requestRender()
  }

  function observe(graph: SceneGraph) {
    return graph.observeNodeChanges({
      before: () => undefined,
      created: () => undefined,
      beforeRecord: () => {
        if (scheduled === graph) return
        scheduled = graph
        // The record changes right after it reports, so the values are read once it has.
        setTimeout(() => void redraw(graph), 0)
      }
    })
  }

  let stop = observe(ctx.graph)
  ctx.onEditorEvent('graph:replaced', (graph) => {
    stop()
    stop = observe(graph)
  })
}
