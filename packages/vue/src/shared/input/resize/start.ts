import type { Editor } from '@open-pencil/core'
import type { HandlePosition } from '@open-pencil/core/geometry'
import type { SceneNode } from '@open-pencil/scene-graph'
import { selectionPlacement } from '@open-pencil/scene-graph/coordinate'
import { layerResizes } from '@open-pencil/scene-graph/generated'
import { enforcedAspectRatio } from '@open-pencil/scene-graph/layout'
import { collectResizeDescendants, createResizeSnapshot } from '@open-pencil/scene-graph/resize'
import { takesOwnSize } from '@open-pencil/scene-graph/slots'

import { getHitHandleByMatrix } from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/**
 * A resize of `node` from `handle`, holding the drag-start state every step scales from. The
 * component's default content of a slot becomes the instance's first (`prepareSizeEdit`).
 */
export function createResizeDrag(
  node: SceneNode,
  handle: HandlePosition,
  cx: number,
  cy: number,
  editor: Editor
): DragResize {
  editor.prepareSizeEdit([node.id])
  const snap = createResizeSnapshot(node)
  return {
    type: 'resize',
    handle,
    startX: cx,
    startY: cy,
    origRect: { x: node.x, y: node.y, width: node.width, height: node.height },
    nodeId: node.id,
    origVectorNetwork: snap.vectorNetwork,
    origFillGeometry: snap.fillGeometry,
    origStrokeGeometry: snap.strokeGeometry,
    origDerivedTextGlyphs: snap.derivedTextGlyphs,
    origStrokes: snap.strokes,
    origTextPathData: snap.textPathData,
    origTextPathBox: snap.textPathBox,
    origKeyframeTracks: snap.keyframeTracks,
    origChildren: collectResizeDescendants(editor.graph, node.id),
    lockedAspectRatio: enforcedAspectRatio(node),
    appliedRect: { x: node.x, y: node.y, width: node.width, height: node.height },
    origPlacement: selectionPlacement(node, editor.graph)
  }
}

export function tryStartResize(cx: number, cy: number, editor: Editor): DragResize | null {
  for (const id of editor.state.selectedIds) {
    const node = editor.graph.getNode(id)
    // A sticky note only scales, from its corners; see `tryStartStickyScale`. A connector is
    // shaped by its ends. A layer an instance takes from its component has no size of its own.
    if (!node || node.locked || !layerResizes(node) || !takesOwnSize(editor.graph, node)) continue
    const handleResult = getHitHandleByMatrix(
      cx,
      cy,
      node,
      editor.graph,
      editor.renderer?.zoom,
      editor.state.rotationPreview
    )
    if (handleResult) return createResizeDrag(node, handleResult.handle, cx, cy, editor)
  }
  return null
}
