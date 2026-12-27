import type { Color } from '../primitives'
import type { Fill, SceneNode } from '../types'
import { readIconTint, readIconTintPaints, tintedPaintKind, withIconTint } from './model'
import { ICON_PAINTS, type IconPaint, type IconTintPaint } from './schema'

const PAINT_LISTS = { fill: 'fills', stroke: 'strokes' } as const

/**
 * A paint an icon's color sets: which list it is in and where, and the opacity it has of its own,
 * such as an SF Symbols hierarchical layer's, which the color's alpha scales.
 */
export interface TintedPaint {
  kind: IconPaint
  index: number
  paint: Fill
  own: number
}

/**
 * The paints of an icon path that its icon's color sets, fills first. A list tinted before its
 * opacities were recorded held the alpha in its color, so each paint's opacity is its own, as it
 * is in a list whose paints were added or removed since, which no longer lines up with them.
 */
export function tintedPaints(path: SceneNode): TintedPaint[] {
  const entries = readIconTintPaints(path)
  return ICON_PAINTS.flatMap((kind) => {
    const entry = entries.find((item) => tintedPaintKind(item) === kind)
    if (entry === undefined) return []
    const paints = path[PAINT_LISTS[kind]]
    const recorded =
      typeof entry !== 'string' && entry.opacities.length === paints.length
        ? entry.opacities
        : undefined
    return paints.map((paint, index) => ({
      kind,
      index,
      paint,
      own: recorded?.[index] ?? paint.opacity
    }))
  })
}

/**
 * A paint tinted in the icon's `color`: its channels at full alpha, and its `own` opacity times
 * the color's alpha, as solid paints hold a color.
 */
export function tintPaint<P extends Fill>(paint: P, color: Color, own: number): P {
  return { ...paint, color: { ...color, a: 1 }, opacity: own * color.a }
}

/** The tint of the paint lists `kinds` names, recording the opacity each paint has of its own. */
export function tintEntries(
  kinds: readonly IconPaint[],
  paints: Pick<SceneNode, 'fills' | 'strokes'>
): IconTintPaint[] {
  return kinds.map((kind) => ({
    paint: kind,
    opacities: paints[PAINT_LISTS[kind]].map((paint) => paint.opacity)
  }))
}

/**
 * An icon path's paints with those its icon's color sets painted in `color`, and its tint with
 * the opacity each has of its own, recorded now for a path tinted before it was.
 */
export function retintIconPath(
  path: SceneNode,
  color: Color
): Pick<SceneNode, 'fills' | 'strokes' | 'pluginData'> {
  const tinted = tintedPaints(path)
  const own = (kind: IconPaint, index: number) =>
    tinted.find((item) => item.kind === kind && item.index === index)?.own
  const retint = <P extends Fill>(kind: IconPaint, paints: P[]) =>
    paints.map((paint, index) => {
      const opacity = own(kind, index)
      return opacity === undefined ? paint : tintPaint(paint, color, opacity)
    })
  return {
    fills: retint('fill', path.fills),
    strokes: retint('stroke', path.strokes),
    pluginData: withIconTint(
      path,
      readIconTint(path).map((kind) => ({
        paint: kind,
        opacities: tinted.filter((item) => item.kind === kind).map((item) => item.own)
      }))
    )
  }
}

/**
 * The alpha the icon's color gives its paths: the share of a tinted paint's own opacity it draws
 * at, from the first paint that has any; 1 when none does. A paint tinted before its opacity was
 * recorded draws at its own, the alpha in its color.
 */
export function iconTintAlpha(paths: readonly SceneNode[]): number {
  for (const path of paths)
    for (const { paint, own } of tintedPaints(path)) if (own > 0) return paint.opacity / own
  return 1
}

/**
 * The color an icon's paths are painted in: its first tinted paint's color at the alpha its
 * opacity holds, or null when every path keeps its own colors.
 */
export function iconTintColor(paths: readonly SceneNode[]): Color | null {
  for (const path of paths) {
    const first = tintedPaints(path).at(0)
    if (first) return { ...first.paint.color, a: first.paint.color.a * iconTintAlpha(paths) }
  }
  return null
}
