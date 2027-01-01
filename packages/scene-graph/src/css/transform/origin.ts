import type { Vector } from '#scene-graph/primitives'
import type { TransformOrigin, TransformOriginAxis } from '#scene-graph/transform3d/types'

import { splitCSSValue } from '../values'
import { depth, length, type CSSTransformBox } from './values'

const ORIGIN_KEYWORDS: Partial<Record<string, { axis: 'x' | 'y' | 'either'; fraction: number }>> = {
  left: { axis: 'x', fraction: 0 },
  right: { axis: 'x', fraction: 1 },
  top: { axis: 'y', fraction: 0 },
  bottom: { axis: 'y', fraction: 1 },
  center: { axis: 'either', fraction: 0.5 }
}

/**
 * Where a CSS position of one or two parts is in `box`, from its top left corner: keywords,
 * percentages, and lengths, the horizontal part first unless a keyword says otherwise, as
 * `top left` does. Null for anything else.
 */
export function parseCSSPosition(parts: readonly string[], box: CSSTransformBox): Vector | null {
  if (parts.length === 0 || parts.length > 2) return null
  // A vertical keyword first, as in `top left`, names the y offset.
  const [first = 'center', second = 'center'] = parts.map((part) => part.toLowerCase())
  const swapped = ORIGIN_KEYWORDS[first]?.axis === 'y' || ORIGIN_KEYWORDS[second]?.axis === 'x'
  const [x, y] = swapped ? [second, first] : [first, second]
  const resolve = (part: string, extent: number, axis: 'x' | 'y') => {
    const keyword = ORIGIN_KEYWORDS[part]
    if (!keyword) return length(part, extent)
    return keyword.axis === axis || keyword.axis === 'either' ? keyword.fraction * extent : null
  }
  const ox = resolve(x, box.width, 'x')
  const oy = resolve(y, box.height, 'y')
  return ox === null || oy === null ? null : { x: ox, y: oy }
}

/**
 * Where a CSS `transform-origin` puts the point an element transforms about, from its border
 * box's top left corner. Its center when it is unset or cannot be read.
 */
export function parseCSSTransformOrigin(value: string | undefined, box: CSSTransformBox): Vector {
  const center = { x: box.width / 2, y: box.height / 2 }
  const tokens = originParts(value)
  return (tokens && parseCSSPosition(tokens.slice(0, 2), box)) ?? center
}

/** An origin's values, or null when it is unset, holds too many, or has no length for a depth. */
function originParts(value: string | undefined): string[] | null {
  const tokens = splitCSSValue(value?.trim() ?? '')
  if (tokens.length === 0 || tokens.length > 3) return null
  return tokens.length === 3 && depth(tokens[2]) === null ? null : tokens
}

/** How far in front of its element a CSS `transform-origin` is, which its third value says. */
export function parseCSSOriginDepth(value: string | undefined): number {
  const last = originParts(value)?.at(2)
  return last === undefined ? 0 : (depth(last) ?? 0)
}

/**
 * A CSS `transform-origin` or `perspective-origin` as a layer keeps it, its percentages as they
 * are. Null for the centre, where both start, which pixels are at only in a `box` they are half
 * of, and for a value this cannot read.
 */
export function transformOriginFromCSS(
  value: string | undefined,
  box?: CSSTransformBox
): TransformOrigin | null {
  const tokens = originParts(value)?.slice(0, 2)
  // Only a percentage or a keyword is further along a wider box.
  const share = tokens && parseCSSPosition(tokens, { width: 100, height: 100 })
  const further = tokens && parseCSSPosition(tokens, { width: 200, height: 200 })
  if (!share || !further) return null
  const axis = (key: 'x' | 'y'): TransformOriginAxis => ({
    unit: share[key] !== further[key] || share[key] === 0 ? 'PERCENT' : 'PIXELS',
    value: share[key]
  })
  const origin = { x: axis('x'), y: axis('y') }
  const centred = ({ unit, value }: TransformOriginAxis, extent: number | undefined) =>
    unit === 'PERCENT' ? value === 50 : extent !== undefined && value === extent / 2
  return centred(origin.x, box?.width) && centred(origin.y, box?.height) ? null : origin
}
