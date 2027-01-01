import type { Color } from '@open-pencil/scene-graph/primitives'

/** A solid paint in the shape a layer, a `.fig` record, and the Figma API all take. */
export interface VisibleSolidPaint {
  type: 'SOLID'
  color: Color
  opacity: number
  visible: true
}

/** A visible solid paint of `color`, kept as given, at `opacity`. */
export function paint(color: Color, opacity = 1): VisibleSolidPaint {
  return { type: 'SOLID', color, opacity, visible: true }
}

/** A visible solid paint of an opaque colour at `opacity`. */
export function solid(r: number, g: number, b: number, opacity = 1): VisibleSolidPaint {
  return paint({ r, g, b, a: 1 }, opacity)
}
