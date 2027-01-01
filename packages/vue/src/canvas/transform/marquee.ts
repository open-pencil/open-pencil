import { canvasRootId, type Editor } from '@open-pencil/core'
import { transformedRectBounds, visualBoundsToRect } from '@open-pencil/scene-graph/geometry'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { getDrawnWorldMatrix } from '@open-pencil/scene-graph/transform3d'

import { isPastPointerDragThreshold } from '#vue/shared/input/drag-threshold'
import { marqueeRect } from '#vue/shared/input/marquee'
import type { DragMarquee } from '#vue/shared/input/types'

function intersects(a: Rect, b: Rect) {
  return a.x + a.width > b.x && a.x < b.x + b.width && a.y + a.height > b.y && a.y < b.y + b.height
}

function encloses(outer: Rect, inner: Rect) {
  return (
    inner.x >= outer.x &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y >= outer.y &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

export function handleMarqueeMove(editor: Editor, d: DragMarquee, cx: number, cy: number) {
  const marquee = marqueeRect(d, cx, cy)

  // Layers are compared by their canvas bounds, so turned and tilted layers match what is drawn.
  const scopeId = d.containerId ?? editor.state.enteredContainerId
  const hits: string[] = []
  for (const node of editor.graph.getChildren(
    scopeId ?? canvasRootId(editor.graph, editor.state)
  )) {
    if (!node.visible || node.locked) continue
    const box = { x: 0, y: 0, width: node.width, height: node.height }
    const bounds = visualBoundsToRect(
      transformedRectBounds(getDrawnWorldMatrix(node, editor.graph), box)
    )
    // As in Figma, on the page a frame or section holding layers needs to be fully enclosed.
    const enclose = !scopeId && editor.graph.isOpenContainer(node.id)
    if (enclose ? encloses(marquee, bounds) : intersects(marquee, bounds)) hits.push(node.id)
  }

  editor.select(hits)
  editor.setMarquee(marquee)
}

/**
 * Ends a marquee; a click on a section's empty area, without a drag, selects it when nothing was
 * selected, as in Figma, where the same click with a selection only deselects.
 */
export function finishMarquee(editor: Editor, d: DragMarquee) {
  const container = d.containerId ? editor.graph.getNode(d.containerId) : undefined
  const marquee = editor.state.marquee
  const zoom = editor.state.zoom
  const dragged =
    !!marquee && isPastPointerDragThreshold(0, 0, marquee.width * zoom, marquee.height * zoom)
  if (!dragged && d.selectsSection && container?.type === 'SECTION') editor.select([container.id])
  editor.setMarquee(null)
}
