import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'
import { pushCreatedSubtreesUndo } from '#core/editor/undo'
import { appendSpecBlock, createSpecNode, renderSpecMarkdown } from '#core/specs'

import { recordEditAsync } from './history/edit'

/** The heading a new spec starts with, selected so typing replaces it. */
const NEW_SPEC_TITLE = 'Untitled'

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
      source: `# ${NEW_SPEC_TITLE}`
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
