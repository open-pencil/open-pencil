import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  getAxisAlignedBoundsInParent,
  getAxisAlignedWorldBounds,
  getNodeLocalMatrix,
  getNodeRotationOrigin,
  getWorldHandles,
  getWorldMatrix
} from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Vector, Rect } from '@open-pencil/scene-graph/primitives'
import {
  drawnPlace,
  isDrawnTilted,
  pointOnDrawnLayer,
  projectedPolygon,
  type DrawnPlace
} from '@open-pencil/scene-graph/transform3d'

import { motionProjectedNode, type MotionView } from './motion'
import type { RotationPreview, ViewportTransform } from './types'

export function projectedNode(node: SceneNode, preview?: RotationPreview | null): SceneNode {
  return node.id === preview?.nodeId ? { ...node, rotation: preview.angle } : node
}

/** Shares the scene graph's pivot/reflection convention; excludes separately applied x/y. */
export function nodeOrientationMatrix(node: SceneNode, preview?: RotationPreview | null) {
  return getNodeLocalMatrix(projectedNode(node, preview), { x: 0, y: 0 })
}

export function viewportMatrix(viewport: ViewportTransform) {
  return Matrix.multiply(
    Matrix.translated(viewport.panX, viewport.panY),
    Matrix.scaled(viewport.zoom, viewport.zoom)
  )
}

/** A read-only view for one draw or input operation. Recreate when the preview changes. */
export function createSceneGeometry(
  graph: SceneGraph,
  preview?: RotationPreview | null,
  motion?: MotionView
) {
  // A turn being previewed is the layer's own, which the timeline then moves and turns further.
  const node = (source: SceneNode) =>
    motionProjectedNode(projectedNode(source, preview), motion?.get(source.id))
  const reader = {
    rootId: graph.rootId,
    getNode(id: string) {
      const source = graph.getNode(id)
      return source ? node(source) : undefined
    }
  }
  // One view serves one draw or input operation, so a layer's world matrix is walked once.
  const worldMatrices = new Map<string, Mat3>()
  const worldMatrix = (source: SceneNode): Mat3 => {
    const cached = worldMatrices.get(source.id)
    if (cached) return cached
    const matrix = getWorldMatrix(node(source), reader)
    worldMatrices.set(source.id, matrix)
    return matrix
  }
  const isTilted = (source: SceneNode) => isDrawnTilted(reader, node(source))
  const drawnPlaces = new Map<string, DrawnPlace>()
  // 3D transforms move what is drawn and not what layout holds, so they count on screen alone.
  const drawn = (source: SceneNode): DrawnPlace => {
    const cached = drawnPlaces.get(source.id)
    if (cached) return cached
    const place = isTilted(source)
      ? drawnPlace(reader, node(source))
      : { matrix: worldMatrix(source), shows: true }
    drawnPlaces.set(source.id, place)
    return place
  }
  const screenMatrix = (source: SceneNode, viewport: ViewportTransform) =>
    Matrix.multiply(viewportMatrix(viewport), drawn(source).matrix)

  function toLocal(source: SceneNode, point: Vector): Vector | null {
    const inverse = Matrix.invert(worldMatrix(source))
    return inverse ? Matrix.mapPoint(inverse, point) : null
  }

  function screenToLocal(
    source: SceneNode,
    point: Vector,
    viewport: ViewportTransform
  ): Vector | null {
    return pointOnDrawnLayer({ matrix: screenMatrix(source, viewport), shows: true }, point)
  }

  /** The corners of a layer as it is drawn, cut where perspective takes it past the viewer. */
  function drawnCorners(source: SceneNode): Vector[] {
    const { width, height } = node(source)
    return projectedPolygon(drawn(source).matrix, [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height }
    ])
  }

  function reflections(source: SceneNode): Vector {
    let current: SceneNode | undefined = node(source)
    let x = 1
    let y = 1
    while (current) {
      if (current.flipX) x *= -1
      if (current.flipY) y *= -1
      current = current.parentId ? reader.getNode(current.parentId) : undefined
    }
    return { x, y }
  }

  return {
    node,
    reflections,
    worldMatrix,
    /** Where a layer is drawn, 3D transforms included, for what shows on screen. */
    screenMatrix,
    drawnMatrix: (source: SceneNode) => drawn(source).matrix,
    drawnCorners,
    /** Whether a 3D transform, its own or one holding it, draws a layer away from its layout. */
    isTilted,
    toLocal,
    /** Where a point of the page falls on a layer as it is drawn; null where it does not show. */
    toDrawnLocal: (source: SceneNode, point: Vector) => pointOnDrawnLayer(drawn(source), point),
    screenToLocal,
    localMatrix: (source: SceneNode) => getNodeLocalMatrix(node(source)),
    toWorld: (source: SceneNode, point: Vector) => Matrix.mapPoint(worldMatrix(source), point),
    toScreen: (source: SceneNode, point: Vector, viewport: ViewportTransform) =>
      Matrix.mapPoint(screenMatrix(source, viewport), point),
    bounds: (source: SceneNode) => getAxisAlignedWorldBounds(node(source), reader),
    /** The axis-aligned box of `source` in the axes of its ancestor `parentId`. */
    boundsInParent: (source: SceneNode, parentId: string) =>
      getAxisAlignedBoundsInParent([node(source)], parentId, reader),
    handles: (source: SceneNode, rect?: Rect) => getWorldHandles(node(source), reader, rect),
    direction(source: SceneNode, vector: Vector): Vector {
      const m = worldMatrix(source)
      return { x: m[0] * vector.x + m[1] * vector.y, y: m[3] * vector.x + m[4] * vector.y }
    },
    /** Same world-space rectangle, with reflected axes removed for readable labels. */
    unreflectedWorldMatrix(source: SceneNode) {
      const world = [...worldMatrix(source)]
      const { x: flipX, y: flipY } = reflections(source)
      const origin = Matrix.mapPoint(world, {
        x: flipX < 0 ? source.width : 0,
        y: flipY < 0 ? source.height : 0
      })
      world[0] *= flipX
      world[3] *= flipX
      world[1] *= flipY
      world[4] *= flipY
      world[2] = origin.x
      world[5] = origin.y
      return world
    },
    rotationOrigin(source: SceneNode): Vector {
      return Matrix.mapPoint(worldMatrix(source), getNodeRotationOrigin(node(source)))
    },
    rotationDirection(source: SceneNode): 1 | -1 {
      const m = worldMatrix(source)
      return m[0] * m[4] - m[1] * m[3] < 0 ? -1 : 1
    },
    rotation(source: SceneNode) {
      const world = worldMatrix(source)
      return (Math.atan2(world[3], world[0]) * 180) / Math.PI
    }
  }
}

export type SceneGeometry = ReturnType<typeof createSceneGeometry>
