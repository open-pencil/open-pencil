/**
 * Figma's corner smoothing as CSS draws it: a `border-radius` and a `corner-shape: superellipse(K)`
 * (CSS Borders 4). Figma's smoothed corner is not a superellipse, so each smoothing has the radius
 * and K whose corner, as Chrome 159 draws it, covers the fewest pixels unlike Figma's: fitted on a
 * 200px corner every 5% and kept every 10%, where the values between follow in a straight line.
 * Up to 30% a plain rounded corner is already as close as any superellipse.
 */
const SMOOTHED_CORNERS: readonly (readonly [smoothing: number, radiusScale: number, k: number])[] =
  [
    [0, 1, 1],
    [0.1, 1, 1],
    [0.2, 1, 1],
    [0.3, 1, 1],
    [0.4, 1.01, 1.02],
    [0.5, 1.084, 1.145],
    [0.6, 1.178, 1.29],
    [0.7, 1.425, 1.61],
    [0.8, 1.588, 1.785],
    [0.9, 1.918, 2.085],
    [1, 2.096, 2.203]
  ]

/** A corner as CSS draws it: its `border-radius` and its `superellipse()` K, 1 for a round one. */
export type CSSCorner = { radius: number; k: number }

/** The CSS corner closest to Figma's corner of `radius` smoothed by `smoothing`, from 0 to 1. */
export function cssCorner(radius: number, smoothing: number): CSSCorner {
  const share = Math.max(0, Math.min(smoothing, 1)) * (SMOOTHED_CORNERS.length - 1)
  const index = Math.min(Math.floor(share), SMOOTHED_CORNERS.length - 2)
  const [, scale0, k0] = SMOOTHED_CORNERS[index]
  const [, scale1, k1] = SMOOTHED_CORNERS[index + 1]
  const t = share - index
  return { radius: radius * (scale0 + (scale1 - scale0) * t), k: k0 + (k1 - k0) * t }
}

/**
 * The Figma corner a CSS one reads as: the smoothing whose K it has and the radius that gives its
 * `border-radius`. A K of 1 or less is a round corner, or a bevel, scoop, or notch that Figma
 * cannot draw, so it reads as round; a K past the table's last is fully smoothed.
 */
export function figmaCorner(radius: number, k: number): { radius: number; smoothing: number } {
  if (!(k > 1)) return { radius, smoothing: 0 }
  for (let index = 1; index < SMOOTHED_CORNERS.length; index++) {
    const [smoothing1, scale1, k1] = SMOOTHED_CORNERS[index]
    if (k > k1 && index < SMOOTHED_CORNERS.length - 1) continue
    const [smoothing0, scale0, k0] = SMOOTHED_CORNERS[index - 1]
    const t = k0 === k1 ? 1 : Math.max(0, Math.min((k - k0) / (k1 - k0), 1))
    const smoothing = smoothing0 + (smoothing1 - smoothing0) * t
    return { radius: radius / (scale0 + (scale1 - scale0) * t), smoothing }
  }
  return { radius, smoothing: 0 }
}
