import { minBy } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  connectorLineEnds,
  connectorRoute,
  connectorSublayers,
  curveMidpoint,
  type ConnectorSide
} from '@open-pencil/scene-graph/connectors'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

import { createSceneGeometry, type SceneGeometry } from './scene'
import type { RotationPreview, ViewportTransform } from './types'

const QUICK_ADD_SHAPE_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'SHAPE_WITH_TEXT',
  'STICKY'
])

/**
 * FigJam's quick-add handles in screen pixels: how far their centres sit from the shape, how near
 * the pointer turns a dot into an arrow, and the radius of the arrow's button, which takes a press.
 */
export const QUICK_ADD_HANDLE = { distance: 20, nearRadius: 36, radius: 14 }

/** The quick-add handle the pointer is near, and whether it is on it, where a press lands. */
export interface QuickAddHover {
  nodeId: string
  side: ConnectorSide
  active: boolean
}

/** Shapes on the current page whose ancestor chain is visible and unlocked. */
export function canQuickAddShape(graph: SceneGraph, node: SceneNode, pageId: string): boolean {
  if (!QUICK_ADD_SHAPE_TYPES.has(node.type)) return false
  return (
    graph.closest(node.id, (layer) => layer.id === pageId || layer.locked || !layer.visible)?.id ===
    pageId
  )
}

/** The four handle centres on screen, where `geometry` draws the shape. */
export function quickAddHandles(
  graph: SceneGraph,
  node: SceneNode,
  viewport: ViewportTransform,
  geometry: SceneGeometry = createSceneGeometry(graph)
) {
  const { width, height } = geometry.node(node)
  const distance = QUICK_ADD_HANDLE.distance / viewport.zoom
  const points: { side: ConnectorSide; local: Vector }[] = [
    { side: 'TOP', local: { x: width / 2, y: -distance } },
    { side: 'RIGHT', local: { x: width + distance, y: height / 2 } },
    { side: 'BOTTOM', local: { x: width / 2, y: height + distance } },
    { side: 'LEFT', local: { x: -distance, y: height / 2 } }
  ]
  return points.map(({ side, local }) => ({
    side,
    point: geometry.toScreen(node, local, viewport)
  }))
}

/** The quick-add handle nearest a screen point, within the reach that turns its dot into an arrow. */
export function hitTestQuickAddHandles(
  handles: ReturnType<typeof quickAddHandles>,
  pointer: Vector
): { side: ConnectorSide; active: boolean } | null {
  const nearest = minBy(
    handles.map(({ side, point }) => ({
      side,
      distance: Math.hypot(point.x - pointer.x, point.y - pointer.y)
    })),
    ({ distance }) => distance
  )
  if (!nearest || nearest.distance > QUICK_ADD_HANDLE.nearRadius) return null
  return { side: nearest.side, active: nearest.distance <= QUICK_ADD_HANDLE.radius }
}

/** Where a connector's line starts and ends on screen, where its end handles sit. */
export function connectorScreenEnds(
  graph: SceneGraph,
  connector: SceneNode,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): { start: Vector; end: Vector } | null {
  const ends = connectorLineEnds(graph, connector)
  if (!ends) return null
  const { line, start, end } = ends
  const [sx, sy, ex, ey] = Matrix.mapPoints(
    createSceneGeometry(graph, preview).screenMatrix(line, viewport),
    [start.x, start.y, end.x, end.y]
  )
  return { start: { x: sx, y: sy }, end: { x: ex, y: ey } }
}

/** An elbow segment's handle, in screen pixels: a bar along the segment. */
export const CONNECTOR_SEGMENT_HANDLE = { length: 20, thickness: 6 }

/** A handle that drags part of a selected connector's line, on screen. */
export type ConnectorRouteHandle =
  /** An elbow segment's handle, at its middle, dragged across it. */
  | { kind: 'segment'; index: number; at: Vector; vertical: boolean; length: number }
  /** A curve's handle, at its middle, dragged anywhere. */
  | { kind: 'curve'; at: Vector }

/**
 * The handles a selected connector's line is dragged by, as FigJam shows them: one on each
 * segment of an elbow, and one midway along a curve. A straight connector has none.
 */
export function connectorRouteHandles(
  graph: SceneGraph,
  connector: SceneNode,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): ConnectorRouteHandle[] {
  const { connectorLineType: lineType } = connector
  if (lineType === 'STRAIGHT') return []
  const route = connectorRoute(graph, connector)
  if (!route) return []
  // The route runs in the connector's parent's axes; the connector only moves it.
  const toScreen = Matrix.multiply(
    createSceneGeometry(graph, preview).screenMatrix(connector, viewport),
    Matrix.translated(-connector.x, -connector.y)
  )
  const screen = (point: Vector) => Matrix.mapPoint(toScreen, point)
  if (lineType === 'CURVED') {
    const curve = route.pieces.at(0)
    return curve ? [{ kind: 'curve', at: screen(curveMidpoint(curve)) }] : []
  }
  return route.pieces.flatMap((piece, index) => {
    const from = screen(piece.from)
    const to = screen(piece.to)
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    if (length === 0) return []
    return [
      {
        kind: 'segment' as const,
        index,
        at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        vertical: Math.abs(to.x - from.x) < Math.abs(to.y - from.y),
        length
      }
    ]
  })
}

/** Where a connector's label plate is on screen, while it has a label to drag. */
export function connectorScreenLabel(
  graph: SceneGraph,
  connector: SceneNode,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): Rect | null {
  const parts = connectorSublayers(graph, connector)
  if (!parts || parts.label.text === '' || !parts.labelBackground.visible) return null
  const plate = parts.labelBackground
  const [x0, y0, x1, y1] = Matrix.mapPoints(
    createSceneGeometry(graph, preview).screenMatrix(plate, viewport),
    [0, 0, plate.width, plate.height]
  )
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0)
  }
}
