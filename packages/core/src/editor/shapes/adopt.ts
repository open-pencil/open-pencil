import type { SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedBoundsInParent } from '@open-pencil/scene-graph/coordinate'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

function covers(outer: Rect, inner: Rect) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

function adoptable(container: SceneNode, sibling: SceneNode) {
  if (sibling.id === container.id || sibling.locked) return false
  // Sections only go into pages and other sections.
  return sibling.type !== 'SECTION' || container.type === 'SECTION'
}

/**
 * Moves the unlocked siblings a frame or section fully covers into it, as Figma does when one is
 * drawn over layers or a section is moved or resized over them. Layers keep their places on the
 * canvas.
 */
export function adoptCoveredLayers(ctx: EditorContext, containerId: string) {
  const container = ctx.graph.getNode(containerId)
  if (container?.type !== 'SECTION' && container?.type !== 'FRAME') return

  const parentId = container.parentId ?? ctx.state.currentPageId
  const area = getAxisAlignedBoundsInParent([container], parentId, ctx.graph)
  const adopted = ctx.graph
    .getChildren(parentId)
    .filter(
      (sibling) =>
        adoptable(container, sibling) &&
        covers(area, getAxisAlignedBoundsInParent([sibling], parentId, ctx.graph))
    )
  if (adopted.length === 0) return

  recordEdit(ctx, { label: 'Adopt covered layers', selection: 'keep' }, () => {
    for (const node of adopted) ctx.graph.reparentNode(node.id, containerId)
  })
}
