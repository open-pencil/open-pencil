import type { Color } from '../primitives'
import type { Fill } from '../types'

/**
 * A color as a solid paint holds it: its channels at full alpha, and its alpha as the paint's
 * opacity, which shapes draw at alone and text draws at times its color's alpha.
 */
export function solidPaintColor(color: Color): Pick<Fill, 'color' | 'opacity'> {
  return { color: { ...color, a: 1 }, opacity: color.a }
}
