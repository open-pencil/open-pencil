import type { SceneNode } from '@open-pencil/scene-graph'
import { copyEffects, copyStrokes } from '@open-pencil/scene-graph/copy'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import {
  createVectorFrameChildren,
  resolveVectorFramePlacement,
  type SVGVectorizeResult
} from '#core/vector/vectorize'

function hasRoundedCorners(node: SceneNode): boolean {
  return node.independentCorners
    ? [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius].some(
        (radius) => radius > 0
      )
    : node.cornerRadius > 0
}

function replacementFrameProps(node: SceneNode) {
  return {
    name: node.name,
    rotation: node.rotation,
    skew: node.skew,
    flipX: node.flipX,
    flipY: node.flipY,
    opacity: node.opacity,
    visible: node.visible,
    locked: node.locked,
    blendMode: node.blendMode,
    effects: copyEffects(node.effects),
    strokes: copyStrokes(node.strokes),
    strokeStyleId: node.strokeStyleId,
    strokeCap: node.strokeCap,
    strokeJoin: node.strokeJoin,
    strokeMiterLimit: node.strokeMiterLimit,
    dashPattern: [...node.dashPattern],
    cornerRadius: node.cornerRadius,
    topLeftRadius: node.topLeftRadius,
    topRightRadius: node.topRightRadius,
    bottomRightRadius: node.bottomRightRadius,
    bottomLeftRadius: node.bottomLeftRadius,
    independentCorners: node.independentCorners,
    cornerSmoothing: node.cornerSmoothing,
    clipsContent: node.clipsContent || hasRoundedCorners(node),
    horizontalConstraint: node.horizontalConstraint,
    verticalConstraint: node.verticalConstraint,
    layoutPositioning: node.layoutPositioning,
    layoutGrow: node.layoutGrow,
    layoutAlignSelf: node.layoutAlignSelf,
    minWidth: node.minWidth,
    maxWidth: node.maxWidth,
    minHeight: node.minHeight,
    maxHeight: node.maxHeight,
    isMask: node.isMask,
    maskType: node.maskType,
    maskIsOutline: node.maskIsOutline
  }
}

export function createVectorizeActions(ctx: EditorContext) {
  function replaceNodeWithVectorFrame(
    nodeId: string,
    vectorized: SVGVectorizeResult
  ): string | null {
    const node = ctx.graph.getNode(nodeId)
    const parentId = node?.parentId
    const parent = parentId ? ctx.graph.getNode(parentId) : null
    if (!node || !parentId || !parent) return null

    const insertIndex = parent.childIds.indexOf(node.id)
    if (insertIndex === -1) return null
    const placement = resolveVectorFramePlacement(node, vectorized.contentBounds)
    const frameId = recordEdit(ctx, { label: 'Vectorize image', selection: 'restore' }, () => {
      const frame = ctx.graph.createNode('FRAME', parentId, {
        ...replacementFrameProps(node),
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        fills: []
      })
      ctx.graph.insertChildAt(frame.id, parentId, insertIndex)
      createVectorFrameChildren(ctx.graph, frame.id, vectorized, placement)
      // A frame that took nothing goes, leaving no step.
      if (frame.childIds.length === 0) {
        ctx.graph.deleteNode(frame.id)
        return null
      }
      deleteKeepingUsedMainComponents(ctx.graph, [node.id])
      ctx.setSelectedIds(new Set([frame.id]))
      return frame.id
    })

    ctx.requestRender()
    return frameId
  }

  return { replaceNodeWithVectorFrame }
}
