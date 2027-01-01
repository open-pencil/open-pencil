import type { Fill, GradientTransform } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'

/** Figma's linear gradient transform from the left edge's middle to the right's. */
const LEFT_TO_RIGHT: GradientTransform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

/** A black to white ramp, as luminance masks use to fade what they mask. */
export function blackToWhite(transform = LEFT_TO_RIGHT): Fill {
  return linearGradient(
    [
      { r: 0, g: 0, b: 0, a: 1 },
      { r: 1, g: 1, b: 1, a: 1 }
    ],
    transform
  )
}

/** A visible linear gradient through `colors`, spaced evenly, from left to right unless turned. */
export function linearGradient(colors: Color[], transform = LEFT_TO_RIGHT): Fill {
  return {
    type: 'GRADIENT_LINEAR',
    color: { r: 0, g: 0, b: 0, a: 1 },
    visible: true,
    opacity: 1,
    gradientStops: colors.map((color, index) => ({
      color,
      position: index / (colors.length - 1)
    })),
    gradientTransform: transform
  }
}
