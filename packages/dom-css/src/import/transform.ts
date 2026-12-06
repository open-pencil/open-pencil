import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  parseCSSTransformOrigin,
  parseCSSTransforms,
  type CSSTransformStyle
} from '@open-pencil/scene-graph/css'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import type { DesignStyleDeclaration } from '../types'
import { pickStyle } from './css-values'
import type { CapturedBox } from './placement'

/** An element's transform properties and the origin they transform about. */
export interface CSSTransform extends CSSTransformStyle {
  origin?: string
  /**
   * The element's box, from the layer's top left, when the layer is not its element's box, as a
   * text layer that takes its lines' box: percentages and the origin refer to the element's box.
   */
  element?: Rect
}

/** Transforms by the id of the layer built for their element. */
export type CSSTransforms = Map<string, CSSTransform>

/** Differences smaller than this, in pixels or degrees, are rounding. */
const EPSILON = 1e-6

/**
 * Records the transform an element's style declares, if any, for the layer `id` captured at
 * `captured`.
 */
export function recordCSSTransform(
  transforms: CSSTransforms,
  id: string,
  style: DesignStyleDeclaration,
  captured?: CapturedBox
): void {
  const element = captured?.element
  // A single line sits where its words start, which is where placement puts it.
  const at =
    captured?.lines === 1 && captured.extent
      ? { x: captured.extent.x, y: captured.box.y }
      : captured?.box
  const transform: CSSTransform = {
    transform: pickStyle(style, 'transform'),
    translate: pickStyle(style, 'translate'),
    rotate: pickStyle(style, 'rotate'),
    scale: pickStyle(style, 'scale'),
    origin: pickStyle(style, 'transform-origin'),
    element: element &&
      at && {
        ...element,
        x: element.x - at.x,
        y: element.y - at.y
      }
  }
  const declared = [transform.transform, transform.translate, transform.rotate, transform.scale]
  if (declared.some((value) => value !== undefined && value.trim() !== 'none')) {
    transforms.set(id, transform)
  }
}

const DEGREE_PRECISION = 1e6

/**
 * Turns and moves a laid-out layer as its element's transform does. A layer turns and mirrors
 * about its center, so the transform's turn becomes its rotation, a mirror its flip, and how far
 * it moves its center its offset; scaling and skewing, which a layer cannot hold, are left out.
 * CSS draws a transformed element without moving the others, so a layer that moves out of auto
 * layout or a grid takes its parent's layout off, which keeps its siblings where they were laid out.
 */
function applyTransform(graph: SceneGraph, node: SceneNode, transform: CSSTransform): void {
  const element = transform.element ?? { x: 0, y: 0, width: node.width, height: node.height }
  const box = { width: element.width, height: element.height }
  const matrix = parseCSSTransforms(transform, box)
  if (!matrix) return
  const [a, c, , b, d] = matrix
  const flipped = a * d - b * c < 0
  // Only a turn that keeps the box's corners square becomes a rotation; a skewed box keeps none.
  const square = Math.abs(a * c + b * d) < EPSILON * Math.max(1, a * a + b * b, c * c + d * d)
  // Read to a millionth of a degree, so 45deg is 45 and not the float its matrix rounds to,
  // which differs between platforms.
  const rotation = square
    ? Math.round(((Math.atan2(b, flipped ? -a : a) * 180) / Math.PI) * DEGREE_PRECISION) /
      DEGREE_PRECISION
    : 0
  const origin = parseCSSTransformOrigin(transform.origin, box)
  // The layer's center, from the element's top left, about which the layer turns.
  const center = { x: node.width / 2 - element.x, y: node.height / 2 - element.y }
  const aboutOrigin = Matrix.multiply(
    Matrix.translated(origin.x, origin.y),
    matrix,
    Matrix.translated(-origin.x, -origin.y)
  )
  const moved = Matrix.mapPoint(aboutOrigin, center)
  const dx = moved.x - center.x
  const dy = moved.y - center.y
  if (Math.abs(rotation) > EPSILON) node.rotation = rotation
  if (square && flipped) node.flipX = !node.flipX
  if (Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON) return
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  // Grid and auto layout alike would put the layer back in its place when they lay out again.
  if (parent && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE') {
    parent.layoutMode = 'NONE'
  }
  node.x += dx
  node.y += dy
}

/**
 * Applies the elements' transforms to their layers once they are laid out, as CSS transforms
 * elements after it lays them out.
 */
export function applyCSSTransforms(graph: SceneGraph, transforms: CSSTransforms): void {
  for (const [id, transform] of transforms) {
    const node = graph.getNode(id)
    if (node) applyTransform(graph, node, transform)
  }
}
