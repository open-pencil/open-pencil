import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { uniq } from 'es-toolkit'

import type { ColorProfile, SceneNode } from '@open-pencil/scene-graph'
import { hasMotion } from '@open-pencil/scene-graph/motion'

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

/**
 * A drawing ready to animate as its layer does: when every shape is painted with one solid fill
 * and one stroke, as a one-paint vector draws, the paint moves from the shapes to the drawing,
 * which they inherit it from, so its fill and stroke tracks play on the drawing; and when the
 * layer trims its strokes, each stroked shape takes a length of 1 for the dashes that trim it.
 * A drawing whose stroke is a saved outline, filled rather than stroked, keeps its paint and
 * draws in full, as does one whose stroke has its own dashes. Returns the drawing, the style of
 * the layer at a moment that animation compares, and what of its paint plays.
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
  const uniform = PAINT_ATTRIBUTES.every(
    (name) =>
      uniq(shapes.map((shape) => shape.attrs[name])).length <= 1 &&
      shapes.every((shape) => solid(shape.attrs[name]))
  )
  const paints = !outlined && uniform && shapes.length > 0 && addresses.some(paintsTrack)
  const trims =
    !outlined &&
    shapes.some(stroked) &&
    !shapes.some((shape) => Object.hasOwn(shape.attrs, 'stroke-dasharray')) &&
    addresses.some((address) => address.startsWith('motion/trim'))
  if (!paints && !trims) return still
  const changed = withShapes(drawing, (shape) => {
    const attrs = paints
      ? Object.fromEntries(
          Object.entries(shape.attrs).filter(
            ([name]) => !(PAINT_ATTRIBUTES as readonly string[]).includes(name)
          )
        )
      : { ...shape.attrs }
    if (trims && stroked(shape)) attrs.pathLength = '1'
    return { ...shape, attrs }
  })
  if (changed.type !== 'element') return still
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
