import { getNodeLocalMatrix, getWorldMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import { paintOrder } from '../layout/stacking'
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

/**
 * Whether a layer has a 3D transform that moves it. One of all zeros leaves it in the plane it is
 * in, as in Figma.
 */
export function isTilted({ transform3d }: Pick<SceneNode, 'transform3d'>): boolean {
  if (!transform3d?.visible) return false
  if (transform3d.type === 'FREEFORM') return transform3d.functions.length > 0
  const { translateZ, rotateX, rotateY, rotateZ } = transform3d
  return translateZ !== 0 || rotateX !== 0 || rotateY !== 0 || rotateZ !== 0
}

function originIn(origin: TransformOrigin | null, node: SceneNode): Vector {
  const along = (axis: 'x' | 'y', size: number) => {
    const { unit, value } = origin?.[axis] ?? { unit: 'PERCENT', value: 50 }
    return unit === 'PIXELS' ? value : (value / 100) * size
  }
  return { x: along('x', node.width), y: along('y', node.height) }
}

/** Whether a container's layers keep their depth, so they cover one another and cross by it. */
export function sharesSpace({ scene3d }: Pick<SceneNode, 'scene3d'>): boolean {
  return scene3d?.preserve3d === true
}

/**
 * A container as it is drawn: one whose layers share its space has no opacity, blending, or
 * effects, as in Figma. They would flatten it. Nor does it clip (`clipsChildren`).
 */
export function inItsSpace(node: SceneNode): SceneNode {
  if (!sharesSpace(node)) return node
  const plain = node.opacity === 1 && node.effects.length === 0
  if (plain && (node.blendMode === 'PASS_THROUGH' || node.blendMode === 'NORMAL')) return node
  return { ...node, opacity: 1, blendMode: 'PASS_THROUGH', effects: [] }
}

/**
 * Whether a layer of a shared space lies in a plane of its own, painted after the one its
 * container and the flat layers in it make: turned itself, hiding its back, as the front of a
 * card that flips does, or holding one that is.
 */
export function hasOwnPlane(nodes: Nodes, node: SceneNode): boolean {
  if (isTilted(node) || sharesSpace(node) || hidesBack(node)) return true
  return node.childIds.some((id) => {
    const child = nodes.getNode(id)
    return child !== undefined && child.visible && hasOwnPlane(nodes, child)
  })
}

/** Whether a container's layers lie in planes of their own, so they are drawn by their depth. */
export function holdsPlanes(nodes: Nodes, node: SceneNode): boolean {
  if (!sharesSpace(node)) return false
  return node.childIds.some((id) => {
    const child = nodes.getNode(id)
    return child?.visible && joinsSpace(nodes, child) && hasOwnPlane(nodes, child)
  })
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
 * A layer's 3D transform as it is drawn: one that masks its siblings, or that one masks, is drawn
 * flat with them, so what its transform does to depth is left out.
 */
export function drawnTransform3d(nodes: Nodes, node: SceneNode): SceneNode['transform3d'] {
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  if (!node.transform3d || !isTilted(node) || !parent || !isInMaskRun(nodes, parent, node)) {
    return node.transform3d
  }
  const { backfaceVisible, visible } = node.transform3d
  const matrix = [...planeInSpace(flattened(transformInSpace(node.transform3d)))]
  return {
    type: 'FREEFORM',
    functions: [{ type: 'MATRIX_3D', matrix }],
    backfaceVisible,
    visible
  }
}

/**
 * Whether a layer of a shared space is painted out of the order of its siblings. Those in planes
 * of their own are painted over the flat ones, which lie in the plane of their container, where
 * they are at the same depth, so they are once a flat one follows any of them.
 */
export function paintsOverFlat(nodes: Nodes, node: SceneNode): boolean {
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  const planes = (layer: SceneNode) => joinsSpace(nodes, layer) && hasOwnPlane(nodes, layer)
  if (!parent || !planes(node)) return false
  const painted = paintOrder(parent).flatMap((id) => nodes.getNode(id) ?? [])
  const shown = painted.filter((layer) => layer.visible)
  return shown.slice(shown.findIndex(planes)).some((layer) => !planes(layer))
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

/** Whether a layer turns in the space its container's other layers turn in, kept in depth. */
export function joinsSpace(nodes: Nodes, node: SceneNode): boolean {
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  return parent !== undefined && sharesSpace(parent) && !isInMaskRun(nodes, parent, node)
}

/** Where a layer's matrix in its parent's axes comes from, for one drawn elsewhere than it rests. */
export type LayerPlacement = (node: SceneNode) => Mat3

/**
 * A container is not drawn edge-on, but what it holds is, so its matrix keeps this much of an area
 * for theirs to be taken from it: under what counts as edge-on, and far over rounding.
 */
const KEPT_AREA = EDGE_ON / 4

function offEdge(matrix: Mat4): Mat4 {
  if (Math.abs(determinant3(flattened(matrix))) > KEPT_AREA) return matrix
  const nudge = transformInSpace({
    type: 'FREEFORM',
    functions: [
      { type: 'ROTATE_X', angle: (KEPT_AREA * 180) / Math.PI },
      { type: 'ROTATE_Y', angle: (KEPT_AREA * 180) / Math.PI }
    ],
    backfaceVisible: true,
    visible: true
  })
  return multiplySpace(matrix, nudge)
}

/**
 * A layer's own axes in space, in the axes of the parent of the outermost container whose space it
 * joins, or of its own parent when it joins none.
 */
export function spaceMatrix(
  nodes: Nodes,
  node: SceneNode,
  placeOf: LayerPlacement = getNodeLocalMatrix
): Mat4 {
  const steps = [planeInSpace(placeOf(node))]
  if (node.transform3d && isTilted(node)) {
    const origin = originIn(node.transformOrigin, node)
    steps.push(aboutPoint(transformInSpace(node.transform3d), origin.x, origin.y))
  }
  // Perspective leaves a flat layer as it is, but not what rises from it in its space.
  if (isTilted(node) || sharesSpace(node)) {
    const perspective = perspectiveOn(nodes, node)
    if (perspective) steps.unshift(perspective)
  }
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  if (parent && joinsSpace(nodes, node)) steps.unshift(spaceMatrix(nodes, parent, placeOf))
  const matrix = multiplySpace(...steps)
  return sharesSpace(node) ? offEdge(matrix) : matrix
}

/** Whether a layer is hidden once it faces away, which its container may turn it to do. */
const hidesBack = ({ transform3d }: SceneNode) =>
  transform3d?.visible === true && !transform3d.backfaceVisible

/** Whether the plane `matrix` puts a layer in shows, given its own 3D transform. */
export function planeShows(node: SceneNode, matrix: Mat4): boolean {
  const area = determinant3(flattened(matrix))
  const facesAway = area * determinant4(matrix) < 0
  return Math.abs(area) > EDGE_ON && !(hidesBack(node) && facesAway)
}

/**
 * How a layer's 3D transform changes where it is drawn, or null for one without. `placed` is the
 * layer's matrix in its parent's axes, where a timeline draws it elsewhere than its own fields do.
 */
export function layerTilt(nodes: Nodes, node: SceneNode, placed?: Mat3): LayerTilt | null {
  if (!isTilted(node)) return null
  const place = placed ?? getNodeLocalMatrix(node)
  const unplace = Matrix.invert(place)
  if (!unplace) return { matrix: Matrix.identity(), shows: false }
  const placeOf = (each: SceneNode) => (each === node ? place : getNodeLocalMatrix(each))
  const matrix = spaceMatrix(nodes, node, placeOf)
  const inParent = Matrix.multiply(flattened(matrix), unplace)
  const parent = node.parentId ? nodes.getNode(node.parentId) : undefined
  const around =
    parent && joinsSpace(nodes, node)
      ? Matrix.invert(flattened(spaceMatrix(nodes, parent, placeOf)))
      : null
  return {
    matrix: around ? Matrix.multiply(around, inParent) : inParent,
    shows: planeShows(node, matrix)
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
  // Whether what holds the space a layer is in shows: a container turned away hides only its plane.
  let spaceShows = true
  for (const layer of pathTo(nodes, node)) {
    const joins = joinsSpace(nodes, layer)
    if (!joins) spaceShows = shows
    const tilt = layerTilt(nodes, layer)
    if (tilt) matrix = Matrix.multiply(matrix, tilt.matrix)
    matrix = Matrix.multiply(matrix, getNodeLocalMatrix(layer))
    if (joins && hasOwnPlane(nodes, layer)) {
      shows = spaceShows && planeShows(layer, spaceMatrix(nodes, layer))
    } else if (tilt) {
      shows &&= tilt.shows
    }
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
