import { isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  attachedConnectors,
  boundEndpoint,
  connectorEndIds,
  createConnector,
  type ConnectorSide
} from '@open-pencil/scene-graph/connectors'
import { localTransformFromWorld } from '@open-pencil/scene-graph/coordinate'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { quickAddTarget } from '#core/editor/connectors/attach'
import { recordEdit } from '#core/editor/history/edit'
import { generatedTextRename } from '#core/editor/text/name'
import type { EditorContext } from '#core/editor/types'
import { canQuickAddShape } from '#core/geometry/connectors'
import { createSceneGeometry, type SceneGeometry } from '#core/geometry/scene'

/** The room FigJam leaves between a shape and the one a quick-add handle places beside it. */
const QUICK_ADD_GAP = 144

/** Where a quick-add handle's connector goes, and the shape it joins or places. */
export interface QuickAddPlacement {
  /** How far the new shape sits from the one it copies, in page coordinates. */
  delta: Vector
  start: ConnectorSide
  end: ConnectorSide
  /** The shape already there, which the connector joins in place of a copy. */
  existing: SceneNode | undefined
  /** Whether a connector already runs from the shape to the one there. */
  joined: boolean
}

function facingSides({ x, y }: Vector): [ConnectorSide, ConnectorSide] {
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? ['RIGHT', 'LEFT'] : ['LEFT', 'RIGHT']
  return y > 0 ? ['BOTTOM', 'TOP'] : ['TOP', 'BOTTOM']
}

/** A handle follows the layer's axes, but the router's magnets follow the page axes. */
export function quickAddDirection(geometry: SceneGeometry, node: SceneNode, side: ConnectorSide) {
  const horizontal = node.width + QUICK_ADD_GAP
  const vertical = node.height + QUICK_ADD_GAP
  const delta = geometry.direction(
    node,
    {
      TOP: { x: 0, y: -vertical },
      RIGHT: { x: horizontal, y: 0 },
      BOTTOM: { x: 0, y: vertical },
      LEFT: { x: -horizontal, y: 0 }
    }[side]
  )
  const [start, end] = facingSides(delta)
  return { delta, start, end }
}

/** What a click on the `side` handle of `node` does, which the canvas previews on hover. */
export function quickAddPlacement(
  graph: SceneGraph,
  node: SceneNode,
  side: ConnectorSide,
  pageId: string
): QuickAddPlacement {
  const geometry = createSceneGeometry(graph)
  const direction = quickAddDirection(geometry, node, side)
  const center = geometry.toWorld(node, { x: node.width / 2, y: node.height / 2 })
  const existing = quickAddTarget(graph, pageId, node.id, {
    x: center.x + direction.delta.x,
    y: center.y + direction.delta.y
  })
  const joined =
    !!existing &&
    attachedConnectors(graph, [node.id]).some((connector) =>
      isEqual(connectorEndIds(graph, connector), [node.id, existing.id])
    )
  return { ...direction, existing, joined }
}

/** The section around `node` that also holds the point beside it, or the page. */
function placementParent(
  graph: SceneGraph,
  geometry: SceneGeometry,
  node: SceneNode,
  point: Vector,
  pageId: string
): SceneNode | undefined {
  const section = graph.closest(node.id, (layer) => {
    if (layer.type !== 'SECTION') return false
    const local = geometry.toLocal(layer, point)
    return (
      !!local && local.x >= 0 && local.y >= 0 && local.x <= layer.width && local.y <= layer.height
    )
  })
  return section ?? graph.getNode(pageId)
}

/** Empties the label of a copied shape, which follows no variable and takes its type's name back. */
function clearLabel(ctx: EditorContext, shape: SceneNode) {
  const label = generatedFrameText(ctx.graph, shape)
  if (!label) return
  ctx.graph.unbindVariable(label.id, 'text')
  ctx.graph.updateNode(label.id, { text: '', styleRuns: [], textParagraphs: [] })
  const rename = generatedTextRename(ctx.graph, label.id, '')
  if (rename) ctx.graph.updateNode(rename.frameId, { name: rename.name })
  ctx.runLayoutForNode(shape.id)
}

/**
 * Copies a shape beside itself and joins the two in one undo step, or joins the shape already
 * there. Shapes joined that way before are left as they are, and the far one is selected.
 */
export function quickAddConnectedShape(
  ctx: EditorContext,
  nodeId: string,
  side: ConnectorSide
): string | null {
  const { graph } = ctx
  const pageId = ctx.state.currentPageId
  const node = graph.getNode(nodeId)
  if (!node || !canQuickAddShape(graph, node, pageId)) return null
  const { delta, start, end, existing, joined } = quickAddPlacement(graph, node, side, pageId)
  if (existing && joined) {
    ctx.setSelectedIds(new Set([existing.id]))
    ctx.requestRender()
    return existing.id
  }
  const geometry = createSceneGeometry(graph)
  const center = geometry.toWorld(node, { x: node.width / 2, y: node.height / 2 })
  const destinationCenter = { x: center.x + delta.x, y: center.y + delta.y }
  const parent = placementParent(graph, geometry, node, destinationCenter, pageId)
  if (!parent) return null
  const placedWorld = Matrix.multiply(
    Matrix.translated(delta.x, delta.y),
    geometry.worldMatrix(node)
  )
  const placement = localTransformFromWorld(node, placedWorld, geometry.worldMatrix(parent))
  if (!placement) return null
  return recordEdit(ctx, { label: 'Add connected shape', selection: 'restore' }, () => {
    const destination = existing ?? graph.cloneTree(node.id, parent.id, placement)
    if (!destination) return null
    if (!existing) clearLabel(ctx, destination)
    const connector = createConnector(graph, pageId, {
      start: boundEndpoint(node.id, start),
      end: boundEndpoint(destination.id, end),
      startCap: 'NONE',
      endCap: 'ARROW_LINES'
    })
    ctx.runLayoutForNode(connector.id)
    ctx.setSelectedIds(new Set([destination.id]))
    ctx.requestRender()
    return destination.id
  })
}
