import type { Effect, SceneNode } from '@open-pencil/scene-graph'
import { parseCSSShadows } from '@open-pencil/scene-graph/css'
import { solidPaintColor } from '@open-pencil/scene-graph/paints'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import type { DesignElement, DesignStyleDeclaration } from '../types'
import { drawsBorder, padForBorder, paintsBackground } from './box'
import { pickStyle } from './css-values'

/**
 * Whether a shadow is a ring around its box, as a focus ring drawn with `box-shadow: 0 0 0 3px`
 * is: outside it, with a spread and no offset, blur or blend.
 */
export function isRing(effect: Effect): boolean {
  const { type, offset, radius, spread, blendMode = 'NORMAL' } = effect
  return (
    type === 'DROP_SHADOW' &&
    offset.x === 0 &&
    offset.y === 0 &&
    radius === 0 &&
    spread > 0 &&
    blendMode === 'NORMAL'
  )
}

/**
 * The shadow of a box that is only a ring, which becomes its outside stroke when `asStroke` says
 * the box takes it so (`ringBecomesStroke`); none when it has other shadows, which an outside
 * stroke would grow, as Figma casts a shadow from the strokes too.
 */
export function ringOf(shadows: readonly Effect[], asStroke: boolean): Effect | null {
  const [ring] = shadows
  return shadows.length === 1 && isRing(ring) && asStroke ? ring : null
}

/**
 * Whether a ring around the box becomes its outside stroke. Figma spreads a shadow only from a
 * filled frame that clips, so a box without a border takes its ring as a stroke, and so does a
 * bordered box with no background, whose ring takes the border's place while it shows; a bordered
 * box with a background keeps the ring a shadow and clips (`spreadsByClipping`).
 */
export function ringBecomesStroke(element: DesignElement, style: DesignStyleDeclaration): boolean {
  return !drawsBorder(element, style) || !paintsBackground(style)
}

/**
 * Makes the one ring around a box its outside stroke where the box takes it so
 * (`ringBecomesStroke`); returns the shadows left. A ring in a border's place keeps the room the
 * border takes as padding, since an outside stroke takes none.
 */
export function applyRing(
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  shadows: Effect[]
): Effect[] {
  const ring = ringOf(shadows, ringBecomesStroke(element, style))
  if (!ring) return shadows
  const { color, spread: weight } = ring
  if (drawsBorder(element, style)) {
    padForBorder(node, style)
    node.strokesIncludedInLayout = false
    node.independentStrokeWeights = false
    node.dashPattern = []
  }
  node.strokes = [
    { type: 'SOLID', ...solidPaintColor(color), weight, visible: true, align: 'OUTSIDE' }
  ]
  node.strokeWeight = weight
  return shadows.filter((shadow) => shadow !== ring)
}

/** How far a box's content may reach past its edges and still count as held, in pixels. */
const HELD_TOLERANCE = 0.5

/** A box's corner radii, clockwise from the top left. */
type CornerRadii = readonly [number, number, number, number]

function cornerRadii(node: SceneNode): CornerRadii {
  const radius = node.cornerRadius
  if (!node.independentCorners) return [radius, radius, radius, radius]
  return [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]
}

/** Whether a point is inside a box with rounded corners, as a clipping frame clips to it. */
function insideRounded(box: Rect, radii: CornerRadii, x: number, y: number): boolean {
  const corners = [
    [box.x, box.y, 1, 1],
    [box.x + box.width, box.y, -1, 1],
    [box.x + box.width, box.y + box.height, -1, -1],
    [box.x, box.y + box.height, 1, -1]
  ] as const
  return corners.every(([cornerX, cornerY, toRight, toBottom], index) => {
    const radius = radii[index]
    const centerX = cornerX + toRight * radius
    const centerY = cornerY + toBottom * radius
    const inCorner = (x - centerX) * toRight < 0 && (y - centerY) * toBottom < 0
    return !inCorner || Math.hypot(x - centerX, y - centerY) <= radius + HELD_TOLERANCE
  })
}

function holds(box: Rect, radii: CornerRadii, inner: Rect): boolean {
  const right = inner.x + inner.width
  const bottom = inner.y + inner.height
  return (
    inner.x >= box.x - HELD_TOLERANCE &&
    inner.y >= box.y - HELD_TOLERANCE &&
    right <= box.x + box.width + HELD_TOLERANCE &&
    bottom <= box.y + box.height + HELD_TOLERANCE &&
    [
      [inner.x, inner.y],
      [right, inner.y],
      [right, bottom],
      [inner.x, bottom]
    ].every(([x, y]) => insideRounded(box, radii, x, y))
  )
}

/** Properties that draw an element past its laid-out box, which a captured box does not show. */
const DRAWN_PAST_BOX = ['transform', 'translate', 'rotate', 'scale'] as const

/**
 * Whether an element draws only inside its own laid-out boxes: no shadow, outline, or text shadow
 * reaching past them, and no transform moving them after layout.
 */
function drawsInItsBoxes(style: DesignStyleDeclaration): boolean {
  return (
    parseCSSShadows(pickStyle(style, 'box-shadow'), 'srgb').length === 0 &&
    parseCSSShadows(pickStyle(style, 'text-shadow'), 'srgb').length === 0 &&
    (pickStyle(style, 'outline-style') ?? 'none') === 'none' &&
    DRAWN_PAST_BOX.every((property) => (pickStyle(style, property) ?? 'none') === 'none')
  )
}

/**
 * Whether everything a box holds is drawn inside its rounded outline, as laid out: its own text
 * and every descendant's box and line of text, none drawing past its boxes. Without a layout,
 * nothing counts as held.
 */
function holdsItsContent(node: SceneNode, element: DesignElement): boolean {
  const box = element.layout?.box
  if (!box) return false
  const radii = cornerRadii(node)
  const within = (each: DesignElement): boolean =>
    each.children.every((child) => {
      if (child.type !== 'element') return true
      const layout = child.layout
      if (!layout || !drawsInItsBoxes(child.computedStyle ?? {})) return false
      const drawn = [layout.box, ...(layout.fragments ?? []), ...(layout.lines ?? [])]
      return drawn.every((rect) => holds(box, radii, rect)) && within(child)
    })
  const ownText = (element.layout?.lines ?? []).every((line) => holds(box, radii, line))
  const ownTextShadow = parseCSSShadows(
    pickStyle(element.computedStyle ?? {}, 'text-shadow'),
    'srgb'
  )
  return ownText && ownTextShadow.length === 0 && within(element)
}

/**
 * Whether a box spreads its shadows only by clipping, as Figma spreads a shadow only from a filled
 * frame that clips: it paints a background, casts a drop shadow with a spread, such as a focus
 * ring around a border, and draws everything it holds inside its rounded outline, so clipping
 * hides nothing. Read once the layer has its effects and corner radii.
 */
export function spreadsByClipping(
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration
): boolean {
  return (
    paintsBackground(style) &&
    node.effects.some((effect) => effect.type === 'DROP_SHADOW' && effect.spread > 0) &&
    holdsItsContent(node, element)
  )
}
