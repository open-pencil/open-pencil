import type { Color } from '../primitives'
import type { Fill, SceneNode } from '../types'
import { readIcon } from './model'

/** The alpha of an icon's color, which its tinted paints carry in their opacity. */
export function iconAlpha(frame: SceneNode): number {
  return readIcon(frame)?.alpha ?? 1
}

/**
 * A tinted paint's opacity without its icon's alpha, such as an SF Symbols hierarchical layer's.
 * A paint tinted at no alpha keeps none of its own, so it reads as opaque.
 */
export function ownPaintOpacity(paint: Fill, alpha: number): number {
  return alpha > 0 ? paint.opacity / alpha : 1
}

/**
 * A paint tinted in the icon's `color`: its channels at full alpha, and its own opacity times the
 * color's alpha, as solid paints hold a color. `previous` is the alpha it was tinted with before.
 */
export function tintPaint<P extends Fill>(paint: P, color: Color, previous = 1): P {
  return {
    ...paint,
    color: { ...color, a: 1 },
    opacity: ownPaintOpacity(paint, previous) * color.a
  }
}
