import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { uniq } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'
import { colorToHex } from '@open-pencil/scene-graph/color'
import { hasMotion } from '@open-pencil/scene-graph/motion'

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

/**
 * A layer's first fill and first stroke as the paint of its drawing: a solid one's color and how
 * opaque it is, `none` for none.
 */
function paintStyle(node: SceneNode): DesignStyleDeclaration {
  const paint = (paints: SceneNode['fills'], name: 'fill' | 'stroke') => {
    const shown = paints.find((each) => each.visible)
    if (shown?.type !== 'SOLID') return { [name]: 'none' }
    const opacity = Number((shown.opacity * shown.color.a).toFixed(4))
    return { [name]: colorToHex(shown.color), [`${name}-opacity`]: String(opacity) }
  }
  return { ...paint(node.fills, 'fill'), ...paint(node.strokes, 'stroke') }
}

/** Whether a track draws what the drawing paints: its first fill or stroke. */
const paintsTrack = (address: string) => /^(fills|strokes)\/0\//.test(address)

/**
 * A drawing ready to animate as its layer does: when every shape is painted with one solid fill
 * and one stroke, as a one-paint vector draws, the paint moves from the shapes to the drawing,
 * which they inherit it from, so its fill and stroke tracks play on the drawing; and when the
 * layer trims its strokes, each stroked shape takes a length of 1 for the dashes that trim it.
 * Returns the drawing, the style of the layer at a moment that animation compares, and whether
 * its paint tracks play.
 */
export function animatableDrawing(
  node: SceneNode,
  drawing: DesignElement,
  styleOf: StyleOf
): { drawing: DesignElement; styleOf: StyleOf; paints: boolean } {
  if (!hasMotion(node)) return { drawing, styleOf, paints: false }
  const addresses = Object.keys(node.keyframeTracks)
  const shapes = shapesOf(drawing)
  const solid = (value: string | undefined) => value === undefined || !value.startsWith('url(')
  const uniform = PAINT_ATTRIBUTES.every(
    (name) =>
      uniq(shapes.map((shape) => shape.attrs[name])).length <= 1 &&
      shapes.every((shape) => solid(shape.attrs[name]))
  )
  const paints = uniform && shapes.length > 0 && addresses.some(paintsTrack)
  const trims = addresses.some((address) => address.startsWith('motion/trim'))
  if (!paints && !trims) return { drawing, styleOf, paints: false }
  const changed = withShapes(drawing, (shape) => {
    const attrs = paints
      ? Object.fromEntries(
          Object.entries(shape.attrs).filter(
            ([name]) => !(PAINT_ATTRIBUTES as readonly string[]).includes(name)
          )
        )
      : { ...shape.attrs }
    if (trims && shape.attrs.stroke && shape.attrs.stroke !== 'none') attrs.pathLength = '1'
    return { ...shape, attrs }
  })
  if (changed.type !== 'element') return { drawing, styleOf, paints: false }
  const painted: StyleOf = paints
    ? (layer) => ({ ...styleOf(layer), ...paintStyle(layer) })
    : styleOf
  return {
    drawing: paints
      ? { ...changed, inlineStyle: { ...changed.inlineStyle, ...paintStyle(node) } }
      : changed,
    styleOf: painted,
    paints
  }
}
