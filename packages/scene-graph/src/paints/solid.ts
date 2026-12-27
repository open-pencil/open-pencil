import type { Color } from '../primitives'
import type { Fill } from '../types'

/**
 * A color as a solid paint holds it: its channels at full alpha, and its alpha as the paint's
 * opacity, which shapes draw at alone and text draws at times its color's alpha.
 */
export function solidPaintColor(color: Color): Pick<Fill, 'color' | 'opacity'> {
  return { color: { ...color, a: 1 }, opacity: color.a }
}

/** A solid paint's color with its opacity as alpha: the color {@link solidPaintColor} stores. */
export function paintColor(paint: Pick<Fill, 'color' | 'opacity'>): Color {
  return { r: paint.color.r, g: paint.color.g, b: paint.color.b, a: paint.opacity }
}
