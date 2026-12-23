import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { uniq } from 'es-toolkit'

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

/**
 * A layer's first fill and first stroke as the paint of its drawing: a solid one's color, in the
 * document's profile, and its paint opacity, as the drawing's shapes are painted; `none` for none.
 */
function paintStyle(node: SceneNode, profile: ColorProfile): DesignStyleDeclaration {
  const paint = (paints: SceneNode['fills'], name: 'fill' | 'stroke') => {
    const shown = paints.find((each) => each.visible)
    if (shown?.type !== 'SOLID') return { [name]: 'none' }
    return {
      [name]: cssColor({ ...shown.color, a: 1 }, profile),
      [`${name}-opacity`]: String(Number(shown.opacity.toFixed(4)))
    }
  }
  return { ...paint(node.fills, 'fill'), ...paint(node.strokes, 'stroke') }
}

/** Whether a track draws what the drawing paints: its first fill or stroke. */
const paintsTrack = (address: string) => /^(fills|strokes)\/0\//.test(address)

const stroked = (shape: DesignElement) =>
  Object.hasOwn(shape.attrs, 'stroke') && shape.attrs.stroke !== 'none'
/** SVG fills a shape that names no fill, so only `none` leaves it out. */
const filled = (shape: DesignElement) => shape.attrs.fill !== 'none'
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
 * A shape's attributes without the paint it now takes from the drawing; a fill or stroke it leaves
 * out stays `none`, so the drawing's paint does not reach it.
 */
function unpainted(shape: DesignElement): Record<string, string> {
  const attrs: Record<string, string> = Object.fromEntries(
    Object.entries(shape.attrs).filter(
      ([name]) => !(PAINT_ATTRIBUTES as readonly string[]).includes(name)
    )
  )
  if (!filled(shape)) attrs.fill = 'none'
  if (!stroked(shape)) attrs.stroke = 'none'
  return attrs
}

/**
 * A drawing ready to animate as its layer does: when every shape is painted with one solid fill
 * and one stroke, as a one-paint vector draws, the paint moves from the shapes to the drawing,
 * which they inherit it from, so its fill and stroke tracks play on the drawing; and when the
 * layer trims its strokes, each stroked shape takes a length of 1 for the dashes that trim it,
 * or, dashed itself, a mask that does. A drawing whose stroke is a saved outline, filled rather
 * than stroked, keeps its paint and draws in full: the vector renderer strokes a trimmed layer's
 * path instead (`trimsPath`). Returns the drawing, the style of the layer at a moment that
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
  const addresses = Object.keys(node.keyframeTracks)
  const shapes = shapesOf(drawing)
  // The canvas strokes a vector's centreline; a saved outline is the stroke already filled.
  const outlined = node.strokes.some((stroke) => stroke.visible) && !shapes.some(stroked)
  const solid = (value: string | undefined) => value === undefined || !value.startsWith('url(')
  // A shape that leaves out the fill or the stroke, as a path's fill drawn apart from its fitted
  // dashes does, takes the other's paint from the drawing all the same.
  const uniform = PAINT_ATTRIBUTES.every((name) => {
    const painting = shapes.filter(name.startsWith('fill') ? filled : stroked)
    return (
      uniq(painting.map((shape) => shape.attrs[name])).length <= 1 &&
      painting.every((shape) => solid(shape.attrs[name]))
    )
  })
  const paints = !outlined && uniform && shapes.length > 0 && addresses.some(paintsTrack)
  const trims = !outlined && shapes.some(stroked) && trimsPath(node)
  if (!paints && !trims) return still
  const masks: DesignElement[] = []
  const changed = withShapes(drawing, (shape) => {
    const attrs = paints ? unpainted(shape) : { ...shape.attrs }
    if (trims && stroked(shape) && dashed(shape)) {
      const id = `${node.id.replace(/[^\w-]/g, '-')}-trim-${masks.length}`
      masks.push(trimMask(id, shape, node))
      attrs.mask = `url(#${id})`
    } else if (trims && stroked(shape)) attrs.pathLength = '1'
    return { ...shape, attrs }
  })
  if (changed.type !== 'element') return still
  appendAll(changed.children, masks)
  const painted: StyleOf = paints
    ? (layer) => ({ ...styleOf(layer), ...paintStyle(layer, profile) })
    : styleOf
  return {
    drawing: paints
      ? { ...changed, inlineStyle: { ...changed.inlineStyle, ...paintStyle(node, profile) } }
      : changed,
    styleOf: painted,
    shows: { paints, trims }
  }
}
