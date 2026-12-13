import type { Color } from '../primitives'
import type { Fill, SceneNode } from '../types'
import { readIconTintPaints, tintedPaintKind, withIconTint } from './model'
import { ICON_PAINTS, type IconPaint, type IconTintPaint } from './schema'

const PAINT_LISTS = { fill: 'fills', stroke: 'strokes' } as const

/**
 * The opacity a tinted paint of an icon path has of its own, such as an SF Symbols hierarchical
 * layer's, which the icon color's alpha scales. A paint tinted before it was recorded held the
 * alpha in its color, so its opacity is its own.
 */
export function ownPaintOpacity(path: SceneNode, kind: IconPaint, paint: Fill): number {
  const entry = readIconTintPaints(path).find((item) => tintedPaintKind(item) === kind)
  return entry !== undefined && typeof entry !== 'string' ? entry.opacity : paint.opacity
}

/**
 * A paint tinted in the icon's `color`: its channels at full alpha, and its `own` opacity times
 * the color's alpha, as solid paints hold a color.
 */
export function tintPaint<P extends Fill>(paint: P, color: Color, own: number): P {
  return { ...paint, color: { ...color, a: 1 }, opacity: own * color.a }
}

/** The tint entry for a paint the icon's color sets, recording the opacity it has of its own. */
export function tintEntry(kind: IconPaint, paint: Fill | undefined): IconTintPaint {
  return { paint: kind, opacity: paint?.opacity ?? 1 }
}

/**
 * An icon path's paints with those its icon's color sets painted in `color`, and its tint with
 * the opacity each has of its own, recorded now for a path tinted before it was.
 */
export function retintIconPath(
  path: SceneNode,
  color: Color
): Pick<SceneNode, 'fills' | 'strokes' | 'pluginData'> {
  const tint = readIconTintPaints(path).map(tintedPaintKind)
  const own = (kind: IconPaint, paint: Fill | undefined) =>
    paint ? ownPaintOpacity(path, kind, paint) : 1
  const retint = <P extends Fill>(kind: IconPaint, paints: P[]) =>
    tint.includes(kind) ? paints.map((paint) => tintPaint(paint, color, own(kind, paint))) : paints
  return {
    fills: retint('fill', path.fills),
    strokes: retint('stroke', path.strokes),
    pluginData: withIconTint(
      path,
      tint.map((kind) => ({ paint: kind, opacity: own(kind, path[PAINT_LISTS[kind]][0]) }))
    )
  }
}

/**
 * The icon color an icon path is painted in: its first tinted paint's color, with the alpha its
 * opacity holds beyond the paint's own. Null when the path keeps its own colors.
 */
export function iconPathColor(path: SceneNode): Color | null {
  const tint = new Set(readIconTintPaints(path).map(tintedPaintKind))
  for (const kind of ICON_PAINTS) {
    const paint = tint.has(kind) ? path[PAINT_LISTS[kind]][0] : undefined
    if (!paint) continue
    const own = ownPaintOpacity(path, kind, paint)
    return { ...paint.color, a: paint.color.a * (own > 0 ? paint.opacity / own : 1) }
  }
  return null
}
