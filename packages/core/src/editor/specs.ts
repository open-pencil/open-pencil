import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'
import { pushCreatedSubtreesUndo } from '#core/editor/undo'
import {
  appendSpecBlock,
  blockLayerMarkdown,
  createSpecNode,
  recordBlockMarkdown,
  renderSpecMarkdown,
  specBlockOf
} from '#core/specs'

import { recordEdit, recordEditAsync } from './history/edit'

/** The heading a new spec starts with, selected so typing replaces it. */
const NEW_SPEC_TITLE = 'Untitled'

/**
 * Records the Markdown of the spec block `textId` is in once Comark has written it from the text
 * just typed, in the step of that typing. Comark writes Markdown asynchronously; a step that has
 * moved on by then, as after an undo, keeps the block as it is, whose Markdown readers then
 * write from its text themselves.
 */
export function recordSpecTextEdit(ctx: EditorContext, textId: string): void {
  const text = ctx.graph.getNode(textId)
  const found = text && specBlockOf(ctx.graph, text)
  if (!found) return
  const step = ctx.undo.peekUndo()
  const { layer } = found
  const record = async () => {
    const source = await blockLayerMarkdown(ctx.graph, layer)
    if (!step || !ctx.graph.getNode(layer.id)) return
    recordEdit(ctx, { label: 'Edit text', joinStep: step }, () =>
      recordBlockMarkdown(ctx.graph, layer, source)
    )
  }
  void record()
}

/** Spec commands: placing a new spec and replacing its Markdown. */
export function createSpecActions(ctx: EditorContext) {
  /**
   * Places a spec with its top-left at `position`, in `parentId`'s coordinates, starting with
   * a heading, and selects it. Returns the spec and its heading, which a caller types into.
   */
  function createSpec(
    parentId: string,
    position: Vector
  ): { spec: SceneNode; title: SceneNode | null } {
    const previousSelection = new Set(ctx.state.selectedIds)
    const spec = createSpecNode(ctx.graph, parentId, {
      x: Math.round(position.x),
      y: Math.round(position.y)
    })
    const title = appendSpecBlock(ctx.graph, spec, {
      kind: 'heading',
      source: `# ${NEW_SPEC_TITLE}`,
      node: ['h1', {}, NEW_SPEC_TITLE]
    })
    ctx.runLayoutForNode(spec.id)
    pushCreatedSubtreesUndo(ctx, 'Create spec', [spec.id], previousSelection)
    ctx.setSelectedIds(new Set([spec.id]))
    ctx.requestRender()
    return { spec, title }
  }

  /** Replaces the spec `id`'s Markdown and redraws its blocks, as one undo step. */
  async function setSpecMarkdown(id: string, markdown: string): Promise<void> {
    if (ctx.graph.getNode(id)?.type !== 'SPEC') return
    await recordEditAsync(ctx, { label: 'Edit spec' }, async () => {
      await renderSpecMarkdown(ctx.graph, id, markdown)
      ctx.runLayoutForNode(id)
    })
    ctx.requestRender()
  }

  /**
   * Places a spec of `markdown` with its top-left at `position`, in `parentId`'s coordinates,
   * named `name`, as one undo step, and selects it: what dropping a Markdown file does.
   */
  async function placeSpecMarkdown(
    parentId: string,
    position: Vector,
    markdown: string,
    name?: string
  ): Promise<SceneNode> {
    const spec = await recordEditAsync(
      ctx,
      { label: 'Place spec', restoresSelection: true },
      async () => {
        const created = createSpecNode(ctx.graph, parentId, {
          x: Math.round(position.x),
          y: Math.round(position.y),
          ...(name ? { name } : {})
        })
        await renderSpecMarkdown(ctx.graph, created.id, markdown)
        ctx.runLayoutForNode(created.id)
        ctx.setSelectedIds(new Set([created.id]))
        return created
      }
    )
    ctx.requestRender()
    return spec
  }

  return { createSpec, setSpecMarkdown, placeSpecMarkdown }
}
