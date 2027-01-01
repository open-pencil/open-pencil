import { getNodeLocalMatrix, getWorldMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import { isVisibleMask } from '../masks'
import Matrix, { type Mat3 } from '../matrix'
import type { Vector } from '../primitives'
import type { SceneNode } from '../types'
import { isAffine, projectedPoint } from './projection'
import {
  aboutPoint,
  determinant3,
  determinant4,
  flattened,
  multiplySpace,
  perspectiveFrom,
  planeInSpace,
  transformInSpace,
  type Mat4
} from './space'
import type { TransformOrigin } from './types'

type Nodes = Pick<SceneGraph, 'getNode'>

/** A layer covering less than this share of its area is seen edge-on, and draws nothing. */
const EDGE_ON = 1e-6

/** How a layer's 3D transform changes where it is drawn. */
export interface LayerTilt {
  /** Applied in the parent's axes, over the layer's own place, turn, skew, and flips. */
  matrix: Mat3
  /** Whether it shows: not seen edge-on, nor from a back that is hidden. */
  shows: boolean
}

/** Whether a layer has a 3D transform that applies. */
export function isTilted(node: Pick<SceneNode, 'transform3d'>): boolean {
  return node.transform3d?.visible === true
}

function originIn(origin: TransformOrigin | null, node: SceneNode): Vector {
  const along = (axis: 'x' | 'y', size: number) => {
    const { unit, value } = origin?.[axis] ?? { unit: 'PERCENT', value: 50 }
    return unit === 'PIXELS' ? value : (value / 100) * size
  }
  return { x: along('x', node.width), y: along('y', node.height) }
}

/** Whether a layer masks its siblings or is masked by one. */
function isInMaskRun(nodes: Nodes, parent: SceneNode, node: SceneNode): boolean {
  for (const id of parent.childIds) {
    const sibling = id === node.id ? node : nodes.getNode(id)
    if (sibling && isVisibleMask(sibling)) return true
    if (id === node.id) return false
  }
  return false
}

/**
 * Whether the perspective of the layer's container reaches it. Masks and what they mask are drawn together first,
 * so none of them takes it, as in Figma.
 */
export function takesPerspective(nodes: Nodes, node: SceneNode): boolean {
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  return parent?.scene3d?.visible === true && !isInMaskRun(nodes, parent, node)
}

/** The perspective a layer is seen in, from its container. */
function perspectiveOn(nodes: Nodes, node: SceneNode): Mat4 | null {
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  const scene = parent?.scene3d
  if (!parent || !scene || scene.perspective < 0 || !takesPerspective(nodes, node)) return null
  const { x, y } = originIn(scene.perspectiveOrigin, parent)
  return aboutPoint(perspectiveFrom(scene.perspective), x, y)
}

/**
 * How a layer's 3D transform changes where it is drawn, or null for one without. `placed` is the
 * layer's matrix in its parent's axes, where a timeline draws it elsewhere than its own fields do.
 */
export function layerTilt(nodes: Nodes, node: SceneNode, placed?: Mat3): LayerTilt | null {
  const { transform3d } = node
  if (!transform3d?.visible) return null
  const place = placed ?? getNodeLocalMatrix(node)
  const unplace = Matrix.invert(place)
  if (!unplace) return { matrix: Matrix.identity(), shows: false }
  const origin = originIn(node.transformOrigin, node)
  const turned = aboutPoint(transformInSpace(transform3d), origin.x, origin.y)
  const perspective = perspectiveOn(nodes, node)
  const inParent = multiplySpace(...(perspective ? [perspective] : []), planeInSpace(place), turned)
  const matrix = Matrix.multiply(flattened(inParent), unplace)
  const area = determinant3(matrix)
  const facesAway = area * determinant4(turned) < 0
  return {
    matrix,
    shows: Math.abs(area) > EDGE_ON && (transform3d.backfaceVisible || !facesAway)
  }
}

/** Where a layer is drawn on the page, and whether it and all it lies in show. */
export type DrawnPlace = LayerTilt

/** The layer and everything holding it, outermost first, up to what `scopeId` holds. */
export function pathTo(nodes: Nodes, node: SceneNode, scopeId?: string): SceneNode[] {
  const path = [node]
  for (let id = node.parentId; id && id !== scopeId;) {
    const parent = nodes.getNode(id)
    if (!parent) break
    path.push(parent)
    id = parent.parentId
  }
  return path.reverse()
}

/** Whether a layer, or one holding it, has a 3D transform, so it is drawn away from its layout. */
export function isDrawnTilted(nodes: Nodes, node: SceneNode): boolean {
  for (let current: SceneNode | undefined = node; current;) {
    if (isTilted(current)) return true
    current = current.parentId ? nodes.getNode(current.parentId) : undefined
  }
  return false
}

/**
 * Where a layer is drawn on the page, with the 3D transforms of everything holding it, each
 * flattened into what holds it. `getWorldMatrix` is where layout has it.
 */
export function drawnPlace(nodes: Nodes, node: SceneNode): DrawnPlace {
  if (!isDrawnTilted(nodes, node)) return { matrix: getWorldMatrix(node, nodes), shows: true }
  let matrix = Matrix.identity()
  let shows = true
  for (const layer of pathTo(nodes, node)) {
    const tilt = layerTilt(nodes, layer)
    if (tilt) {
      matrix = Matrix.multiply(matrix, tilt.matrix)
      shows &&= tilt.shows
    }
    matrix = Matrix.multiply(matrix, getNodeLocalMatrix(layer))
  }
  return { matrix, shows }
}

export const getDrawnWorldMatrix = (node: SceneNode, nodes: Nodes): Mat3 =>
  drawnPlace(nodes, node).matrix

/**
 * The point of a layer drawn at `point` on the page, in the layer's own axes, or null where the
 * layer does not show.
 */
export function pointOnDrawnLayer({ matrix, shows }: DrawnPlace, point: Vector): Vector | null {
  const inverse = shows ? Matrix.invert(matrix) : null
  if (!inverse) return null
  // The inverse's depth is one over the matrix's, so a point behind the viewer is refused alike.
  return isAffine(inverse) ? Matrix.mapPoint(inverse, point) : projectedPoint(inverse, point)
}
