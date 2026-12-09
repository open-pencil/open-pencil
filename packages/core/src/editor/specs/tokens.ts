import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

import type { EditorContext } from '#core/editor/types'
import type { TokenImportPlan } from '#core/io/formats/design-tokens/plan'
import { redrawSpecTokens } from '#core/specs'

/** How the editor imports tokens: as one undo step, as the Variables window's import does. */
export interface SpecTokenImport {
  importDesignTokens: (plan: TokenImportPlan) => unknown
}

/** Whether a change to `node` can change what a spec's DESIGN.md front matter holds or shows. */
function touchesFrontmatter(node: SceneNode): boolean {
  const block = readSpecBlock(node)
  return block?.kind === 'raw' && block.source.startsWith('---')
}

/**
 * Keeps the tokens specs show in step with their variables: a variable, collection, or text style
 * changing, by editing, undo, a script, or a collaborator, draws the tokens again once the burst of
 * changes settles, and writes them into a DESIGN.md front matter. The values are derived, so they
 * are drawn outside every edit and take no undo step; the text being typed into is left alone until
 * the next change. Tokens typed into a DESIGN.md front matter go the other way: they are imported
 * into the variables and text styles as an undo step of their own.
 */
export function createSpecTokenSync(ctx: EditorContext, tokens: SpecTokenImport) {
  /** The graph a redraw is queued for, so a replaced document's queued pass never blocks the next. */
  let scheduled: SceneGraph | null = null
  /** Specs whose front matter changed, whose tokens are imported before the redraw. */
  const edited = new Set<string>()

  /** Imports the tokens typed into the edited specs' front matter. */
  async function importEdited(graph: SceneGraph) {
    const specIds = [...edited]
    edited.clear()
    const { designFrontmatterImport, specDesignFrontmatter } =
      await import('#core/io/formats/design-md/live')
    for (const id of specIds) {
      const spec = graph.getNode(id)
      const front = spec?.type === 'SPEC' ? specDesignFrontmatter(graph, spec) : null
      if (!front || front.layer.id === ctx.state.editingTextId) continue
      const plan = await designFrontmatterImport(graph, front.source)
      if (plan && ctx.graph === graph) tokens.importDesignTokens(plan)
    }
  }

  async function redraw(graph: SceneGraph) {
    if (scheduled === graph) scheduled = null
    if (ctx.graph !== graph) return
    if (edited.size > 0) await importEdited(graph)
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

  function schedule(graph: SceneGraph) {
    if (scheduled === graph) return
    scheduled = graph
    // The record changes right after it reports, so the values are read once it has.
    setTimeout(() => void redraw(graph), 0)
  }

  function observe(graph: SceneGraph) {
    return graph.observeNodeChanges({
      before: (node) => {
        if (node.sharedStyleType === 'TEXT') schedule(graph)
        else if (touchesFrontmatter(node) && node.parentId) {
          edited.add(node.parentId)
          schedule(graph)
        }
      },
      created: (node) => {
        if (!touchesFrontmatter(node) || !node.parentId) return
        edited.add(node.parentId)
        schedule(graph)
      },
      beforeRecord: () => schedule(graph)
    })
  }

  let stop = observe(ctx.graph)
  ctx.onEditorEvent('graph:replaced', (graph) => {
    stop()
    edited.clear()
    stop = observe(graph)
  })

  return {
    /** Brings a spec just made a DESIGN.md in step: its front matter's tokens, then the document's. */
    syncSpecTokens(specId: string) {
      edited.add(specId)
      schedule(ctx.graph)
    }
  }
}
