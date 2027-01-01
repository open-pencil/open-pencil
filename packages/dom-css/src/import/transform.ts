import { round } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { localTransformFromWorld } from '@open-pencil/scene-graph/coordinate'
import {
  parseCSSLayerTransform,
  parseCSSNumber,
  parseCSSOriginDepth,
  parseCSSTransformOrigin,
  transformOriginFromCSS,
  type CSSLayerTransform,
  type CSSTransformStyle
} from '@open-pencil/scene-graph/css'
import { MAX_SKEW } from '@open-pencil/scene-graph/layout'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { MIN_RESCALE, rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import {
  NO_PERSPECTIVE,
  NO_TURN,
  sceneOrNone,
  takesScene3d,
  takesTransform3d,
  transformOriginOrCentre,
  type TransformOrigin
} from '@open-pencil/scene-graph/transform3d'

import type { DesignStyleDeclaration } from '../types'
import { pickStyle } from './css-values'
import type { CapturedBox } from './placement'

/** The space an element gives its children: how far they are seen from, and whether they share it. */
interface CSSScene {
  perspective: number | null
  perspectiveOrigin: string | undefined
  preserve3d: boolean
}

/** An element's transform properties and the origin they transform about. */
export interface CSSTransform extends CSSTransformStyle {
  origin?: string
  /** `backface-visibility`. */
  backface?: string
  /** What the element sets for the ones in it to turn in. */
  scene?: CSSScene
  /**
   * Where the layer was captured, when its box is not its element's, as a text layer that takes
   * its lines' box: percentages and the origin refer to the element's box. Read once placement is
   * done, which may widen a text layer's box.
   */
  captured?: CapturedBox
}

/** The element's box from the layer's top left, when the layer's captured box is not the element's. */
function elementOffset(captured: CapturedBox | undefined): Rect | undefined {
  const element = captured?.element
  if (!element) return undefined
  // A single line sits where its words start, which is where placement puts it.
  const at =
    captured.lines === 1 && captured.extent
      ? { x: captured.extent.x, y: captured.box.y }
      : captured.box
  return { ...element, x: element.x - at.x, y: element.y - at.y }
}

/** Transforms by the id of the layer built for their element. */
export type CSSTransforms = Map<string, CSSTransform>

/** Differences smaller than this, in pixels or degrees, are rounding. */
const EPSILON = 1e-6

const isSet = (value: string | undefined, unset: string) =>
  value !== undefined && value.trim() !== unset

/** Properties that flatten what an element holds whatever its `transform-style` says. */
const FLATTENS: readonly (readonly [property: string, unset: string])[] = [
  ['overflow', 'visible'],
  ['overflow-x', 'visible'],
  ['overflow-y', 'visible'],
  ['filter', 'none'],
  ['backdrop-filter', 'none'],
  ['clip-path', 'none'],
  ['mask-image', 'none'],
  ['mix-blend-mode', 'normal'],
  ['isolation', 'auto']
]

function isFlattened(style: DesignStyleDeclaration): boolean {
  const opacity = parseCSSNumber(pickStyle(style, 'opacity'))
  if (opacity !== null && opacity < 1) return true
  return FLATTENS.some(([property, unset]) => isSet(pickStyle(style, property), unset))
}

/** The space a style gives an element's children, or undefined when it gives none. */
function sceneOf(style: DesignStyleDeclaration): CSSScene | undefined {
  const distance = parseCSSNumber(pickStyle(style, 'perspective'))
  const perspective = distance !== null && distance >= 0 ? distance : null
  const shared = pickStyle(style, 'transform-style')?.trim() === 'preserve-3d'
  const preserve3d = shared && !isFlattened(style)
  if (perspective === null && !preserve3d) return undefined
  return { perspective, perspectiveOrigin: pickStyle(style, 'perspective-origin'), preserve3d }
}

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
  const transform: CSSTransform = {
    transform: pickStyle(style, 'transform'),
    translate: pickStyle(style, 'translate'),
    rotate: pickStyle(style, 'rotate'),
    scale: pickStyle(style, 'scale'),
    origin: pickStyle(style, 'transform-origin'),
    backface: pickStyle(style, 'backface-visibility'),
    scene: sceneOf(style),
    captured
  }
  const declared = [transform.transform, transform.translate, transform.rotate, transform.scale]
  if (
    declared.some((value) => isSet(value, 'none')) ||
    isSet(transform.backface, 'visible') ||
    transform.scene
  ) {
    transforms.set(id, transform)
  }
}

const DEGREE_DECIMALS = 6

const PIXEL_DECIMALS = 4

/** Layers that take an uneven scale by their size alone, having no content to keep in proportion. */
const STRETCHABLE = new Set<SceneNode['type']>(['FRAME', 'RECTANGLE', 'ELLIPSE'])

/**
 * Scales a layer by `sx` across and `sy` down, from its top left, and says whether it did: an
 * even scale scales the layer and everything in it, as the Scale tool does; an uneven one only
 * a box with nothing in it, which it stretches.
 */
function scaleLayer(graph: SceneGraph, node: SceneNode, sx: number, sy: number): boolean {
  if (Math.abs(sx - 1) < EPSILON && Math.abs(sy - 1) < EPSILON) return true
  if (Math.abs(sx - sy) < EPSILON && sx >= MIN_RESCALE && node.type !== 'GROUP') {
    rescaleNodeTree(graph, node.id, sx)
    return true
  }
  if (!STRETCHABLE.has(node.type) || node.childIds.length > 0) return false
  graph.updateNode(node.id, { width: node.width * sx, height: node.height * sy })
  return true
}

/**
 * The turn and skew a matrix gives a layer, read to a millionth of a degree, so 45deg is 45 and
 * not the float its matrix rounds to, which differs between platforms.
 */
function layerTurn(node: SceneNode, matrix: Mat3, leans: boolean) {
  const placed = localTransformFromWorld(node, matrix, Matrix.identity())
  return {
    rotation: round(placed?.rotation ?? 0, DEGREE_DECIMALS),
    skew: leans ? round(placed?.skew ?? 0, DEGREE_DECIMALS) : 0
  }
}

/** Whether a transform leans its axes further than a layer can, whose size must not make up for it. */
function leansTooFar([a, c, , b, d]: Mat3): boolean {
  const sine = (a * c + b * d) / (Math.hypot(a, b) * Math.hypot(c, d))
  return Math.abs(sine) > Math.sin(((MAX_SKEW + EPSILON) * Math.PI) / 180)
}

/** Gives a layer the space its element's children turn in. */
function applyScene(node: SceneNode, scene: CSSScene, box: { width: number; height: number }) {
  if (!takesScene3d(node)) return
  node.scene3d = sceneOrNone({
    perspective: scene.perspective ?? NO_PERSPECTIVE,
    perspectiveOrigin: transformOriginFromCSS(scene.perspectiveOrigin, box),
    preserve3d: scene.preserve3d,
    visible: true
  })
}

const pixels = (value: number) => ({ unit: 'PIXELS', value: round(value, PIXEL_DECIMALS) }) as const

/**
 * Turns a placed layer out of the plane as its element is turned, about the element's origin. The
 * origin stays as CSS has it, percentages included, where the layer's box is its element's.
 */
function applySpace(
  node: SceneNode,
  transform: CSSTransform,
  { space, offset }: CSSLayerTransform,
  element: Rect,
  resized: boolean
): void {
  const backfaceVisible = transform.backface?.trim() !== 'hidden'
  if ((!space && backfaceVisible) || !takesTransform3d(node)) return
  node.transform3d = { ...(space ?? NO_TURN), backfaceVisible, visible: true }
  const apart = [
    element.x - offset.x,
    element.y - offset.y,
    ...(resized ? [] : [element.width - node.width, element.height - node.height])
  ]
  const own = apart.every((by) => Math.abs(by) < EPSILON)
  const origin = parseCSSTransformOrigin(transform.origin, element)
  const written: TransformOrigin | null = own
    ? transformOriginFromCSS(transform.origin, element)
    : {
        x: pixels(origin.x + element.x - offset.x),
        y: pixels(origin.y + element.y - offset.y)
      }
  node.transformOrigin = written && transformOriginOrCentre(written)
}

/**
 * Turns, scales, and moves a laid-out layer as its element's transform does. A layer turns and
 * mirrors about its center, so the transform's turn becomes its rotation, a lean its skew, a
 * mirror its flip, its scale the layer's size where `scaleLayer` can give it one, and how far it
 * moves its center its offset. A scale the layer cannot take is left out: the layer then keeps its
 * size, centered where the transformed element is.
 * CSS draws a transformed element without moving the others, so a layer that moves or resizes
 * out of auto layout or a grid takes its parent's layout off, which keeps its siblings where they
 * were laid out.
 */
function applyTransform(graph: SceneGraph, node: SceneNode, transform: CSSTransform): void {
  const element = elementOffset(transform.captured) ?? {
    x: 0,
    y: 0,
    width: node.width,
    height: node.height
  }
  const box = { width: element.width, height: element.height }
  if (transform.scene) applyScene(node, transform.scene, box)
  const read = parseCSSLayerTransform(transform, box, parseCSSOriginDepth(transform.origin))
  if (!read) return
  const matrix = read.plane
  const [a, c, , b, d] = matrix
  const flipped = a * d - b * c < 0
  const drawable = !leansTooFar(matrix)
  const { rotation, skew } = layerTurn({ ...node, flipX: flipped }, matrix, drawable)
  const origin = parseCSSTransformOrigin(transform.origin, box)
  // The layer's center, from the element's top left, about which the layer turns.
  const center = { x: node.width / 2 - element.x, y: node.height / 2 - element.y }
  const aboutOrigin = Matrix.multiply(
    Matrix.translated(origin.x, origin.y),
    matrix,
    Matrix.translated(-origin.x, -origin.y)
  )
  const moved = Matrix.mapPoint(aboutOrigin, center)
  const { width, height } = node
  const resized =
    drawable &&
    scaleLayer(graph, node, Math.hypot(a, b), Math.hypot(c, d)) &&
    (width !== node.width || height !== node.height)
  applySpace(node, transform, read, element, resized)
  // The layer's top left moves with its center, and by half of what it grew or shrank.
  const dx = moved.x - center.x + (width - node.width) / 2
  const dy = moved.y - center.y + (height - node.height) / 2
  if (Math.abs(rotation) > EPSILON) node.rotation = rotation
  if (Math.abs(skew) > EPSILON) node.skew = skew
  if (flipped) node.flipX = !node.flipX
  if (!resized && Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON) return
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
 * elements after it lays them out, children before their parents.
 */
export function applyCSSTransforms(graph: SceneGraph, transforms: CSSTransforms): void {
  // Children first, recorded after their parents: a parent's scale then scales what a child's
  // transform moved, as CSS composes nested transforms.
  for (const [id, transform] of [...transforms].toReversed()) {
    const node = graph.getNode(id)
    if (node) applyTransform(graph, node, transform)
  }
}
