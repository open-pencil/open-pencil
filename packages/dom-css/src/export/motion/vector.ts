import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'

import type { ColorProfile, SceneNode } from '@open-pencil/scene-graph'
import { hasMotion, trimsPath } from '@open-pencil/scene-graph/motion'
import { appendAll } from '@open-pencil/std/arrays'

import { cssColor } from '../css'
import type { StyleOf } from './plan'

/** The elements an exported drawing paints with its layer's fill and stroke. */
const SHAPES = new Set(['path', 'polygon', 'polyline', 'rect', 'circle', 'ellipse', 'line'])

function shapesOf(element: DesignElement): DesignElement[] {
  return element.children.flatMap((child) =>
    child.type === 'element'
      ? [...(SHAPES.has(child.tagName) ? [child] : []), ...shapesOf(child)]
      : []
  )
}

function withShapes(node: DesignNode, change: (shape: DesignElement) => DesignElement): DesignNode {
  if (node.type !== 'element') return node
  const children = node.children.map((child) => withShapes(child, change))
  const changed = { ...node, children }
  return SHAPES.has(node.tagName) ? change(changed) : changed
}

const PAINT_ATTRIBUTES = ['fill', 'stroke', 'fill-opacity', 'stroke-opacity'] as const

/** What of a layer's paint its exported element shows animating. */
export interface DrawingMotion {
  /** Its first fill's and first stroke's tracks. */
  paints: boolean
  /** Its path trims. */
  trims: boolean
}

/** A paint a drawing's shapes take from it, as a property of their own and its opacity. */
type PaintChannel = 'fill' | 'stroke'

/**
 * The custom properties a drawing holds its layer's first fill and first stroke in, for its shapes
 * to paint with: whatever the vector renderer draws in a paint, a head or cap in the stroke's
 * colour too, follows it as it animates.
 */
export const DRAWING_PAINT_PROPERTIES = {
  fill: '--op-paint-fill',
  'fill-opacity': '--op-paint-fill-opacity',
  stroke: '--op-paint-stroke',
  'stroke-opacity': '--op-paint-stroke-opacity'
} as const

/** What a vector renderer writes in place of a layer's solid paint and its opacity. */
export type DrawingPaintValues = Partial<Record<keyof typeof DRAWING_PAINT_PROPERTIES, string>>

/**
 * The `@property` rules that let the drawing paint properties ease between keyframes, as colours
 * and numbers rather than switching halfway.
 */
export const DRAWING_PAINT_RULES: readonly string[] = (['fill', 'stroke'] as const).flatMap(
  (channel) => [
    `@property ${DRAWING_PAINT_PROPERTIES[channel]} { syntax: '<color>'; inherits: true; initial-value: transparent; }`,
    `@property ${DRAWING_PAINT_PROPERTIES[`${channel}-opacity`]} { syntax: '<number>'; inherits: true; initial-value: 1; }`
  ]
)

const CHANNELS = { fill: 'fills', stroke: 'strokes' } as const

/** A layer's first visible fill or stroke. */
const shownPaint = (node: SceneNode, channel: PaintChannel) =>
  node[CHANNELS[channel]].find((paint) => paint.visible)

/** Whether a track draws what the drawing paints: its first fill or stroke. */
const paintsTrack = (address: string) => /^(fills|strokes)\/0\//.test(address)

/**
 * The paint a layer's vector renderer should write as the drawing's properties: its solid first
 * fill and first stroke, when its timeline moves either. A gradient or image keeps its own paint.
 */
export function drawingPaints(node: SceneNode): DrawingPaintValues | undefined {
  if (!hasMotion(node) || !Object.keys(node.keyframeTracks).some(paintsTrack)) return undefined
  const values: DrawingPaintValues = {}
  for (const channel of ['fill', 'stroke'] as const) {
    if (shownPaint(node, channel)?.type !== 'SOLID') continue
    const opacity = `${channel}-opacity` as const
    values[channel] = `var(${DRAWING_PAINT_PROPERTIES[channel]})`
    values[opacity] = `var(${DRAWING_PAINT_PROPERTIES[opacity]})`
  }
  return Object.keys(values).length > 0 ? values : undefined
}

/**
 * The drawing paint properties for a layer at a moment: each paint's colour, in the document's
 * profile, and its paint opacity, as the shapes are painted; transparent while it is hidden.
 */
function paintProperties(
  node: SceneNode,
  profile: ColorProfile,
  channels: readonly PaintChannel[]
): DesignStyleDeclaration {
  const style: DesignStyleDeclaration = {}
  for (const channel of channels) {
    const shown = shownPaint(node, channel)
    const solid = shown?.type === 'SOLID'
    style[DRAWING_PAINT_PROPERTIES[channel]] = solid
      ? cssColor({ ...shown.color, a: 1 }, profile)
      : 'transparent'
    style[DRAWING_PAINT_PROPERTIES[`${channel}-opacity`]] = solid
      ? String(Number(shown.opacity.toFixed(4)))
      : '0'
  }
  return style
}

/**
 * An element with each attribute the renderer wrote as a drawing paint property moved to its
 * style, where CSS resolves `var()`, and the channels it found.
 */
function paintedElement(
  element: DesignElement,
  values: ReadonlyMap<string, PaintChannel>,
  found: Set<PaintChannel>
): DesignElement {
  const attrs: Record<string, string> = {}
  const style: DesignStyleDeclaration = {}
  for (const [name, value] of Object.entries(element.attrs)) {
    const channel = values.get(value)
    if (!channel) {
      attrs[name] = value
      continue
    }
    style[name] = value
    found.add(channel)
  }
  if (Object.keys(style).length === 0) return element
  return { ...element, attrs, inlineStyle: { ...element.inlineStyle, ...style } }
}

function withElements(
  node: DesignNode,
  change: (element: DesignElement) => DesignElement
): DesignNode {
  if (node.type !== 'element') return node
  return change({ ...node, children: node.children.map((child) => withElements(child, change)) })
}

const stroked = (shape: DesignElement) =>
  Object.hasOwn(shape.attrs, 'stroke') && shape.attrs.stroke !== 'none'
const dashed = (shape: DesignElement) => Object.hasOwn(shape.attrs, 'stroke-dasharray')

/** What a shape's own attributes say about how it is drawn, not about where it is or its paint. */
const TRIM_MASK_DROPS = new Set([
  ...PAINT_ATTRIBUTES,
  'id',
  'mask',
  'clip-path',
  'stroke-dasharray',
  'stroke-dashoffset'
])

/**
 * A mask that shows the part of a dashed shape the trim keeps: the shape again, stroked white
 * over a length of 1, so it takes the dashes the drawing animates while the shape keeps its own.
 */
function trimMask(id: string, shape: DesignElement, node: SceneNode): DesignElement {
  const attrs = Object.fromEntries(
    Object.entries(shape.attrs).filter(([name]) => !TRIM_MASK_DROPS.has(name))
  )
  // Over the layer and as far round it as its stroke, caps, and joins reach: a line's own box
  // has no height for the stroke to show in.
  const weight = Number(shape.attrs['stroke-width'] ?? 1)
  const reach = (Number.isFinite(weight) ? weight : 1) * Math.max(2, node.strokeMiterLimit) + 1
  return {
    type: 'element',
    tagName: 'mask',
    attrs: {
      id,
      maskUnits: 'userSpaceOnUse',
      x: String(-reach),
      y: String(-reach),
      width: String(node.width + 2 * reach),
      height: String(node.height + 2 * reach)
    },
    children: [
      {
        ...shape,
        // Fully shown where it draws: the stroke's own opacity is the shape's to give.
        attrs: { ...attrs, fill: 'none', stroke: 'white', 'stroke-opacity': '1', pathLength: '1' },
        children: []
      }
    ]
  }
}

/**
 * A drawing ready to animate as its layer does. When the vector renderer wrote the layer's paint
 * as the drawing paint properties (`drawingPaints`), they move to the shapes' style and the
 * drawing holds them, so its fill and stroke tracks play on the drawing and reach every shape
 * that paints with them. When the layer trims its strokes, each stroked shape takes a length of 1
 * for the dashes that trim it, or, dashed itself, a mask that does. A drawing whose stroke is a
 * saved outline, filled rather than stroked, draws in full: the vector renderer strokes a trimmed
 * layer's path instead (`trimsPath`). Returns the drawing, the style of the layer at a moment that
 * animation compares, and what of its paint plays.
 */
export function animatableDrawing(
  node: SceneNode,
  drawing: DesignElement,
  styleOf: StyleOf,
  profile: ColorProfile
): { drawing: DesignElement; styleOf: StyleOf; shows: DrawingMotion } {
  const still = { drawing, styleOf, shows: { paints: false, trims: false } }
  if (!hasMotion(node)) return still
  const shapes = shapesOf(drawing)
  // The canvas strokes a vector's centreline; a saved outline is the stroke already filled.
  const outlined = node.strokes.some((stroke) => stroke.visible) && !shapes.some(stroked)
  const trims = !outlined && shapes.some(stroked) && trimsPath(node)
  const masks: DesignElement[] = []
  const trimmed = withShapes(drawing, (shape) => {
    const attrs = { ...shape.attrs }
    if (trims && stroked(shape) && dashed(shape)) {
      const id = `${node.id.replace(/[^\w-]/g, '-')}-trim-${masks.length}`
      masks.push(trimMask(id, shape, node))
      attrs.mask = `url(#${id})`
    } else if (trims && stroked(shape)) attrs.pathLength = '1'
    return { ...shape, attrs }
  })
  const found = new Set<PaintChannel>()
  const values = new Map(
    Object.entries(drawingPaints(node) ?? {}).map(([name, value]) => [
      value,
      name.startsWith('stroke') ? ('stroke' as const) : ('fill' as const)
    ])
  )
  const changed = withElements(trimmed, (element) => paintedElement(element, values, found))
  const channels = [...found]
  const paints = channels.length > 0
  if ((!paints && !trims) || changed.type !== 'element') return still
  appendAll(changed.children, masks)
  const painted: StyleOf = paints
    ? (layer) => ({ ...styleOf(layer), ...paintProperties(layer, profile, channels) })
    : styleOf
  return {
    drawing: paints
      ? {
          ...changed,
          inlineStyle: { ...changed.inlineStyle, ...paintProperties(node, profile, channels) }
        }
      : changed,
    styleOf: painted,
    shows: { paints, trims }
  }
}
