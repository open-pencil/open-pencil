import { isEqualWith } from 'es-toolkit/predicate'

/**
 * A length times an instance's scale, as Figma computes it: both at single precision, and the
 * product rounded to single precision, as `.fig` stores it. Figma multiplies at every instance
 * level, so nested scales give its value only when applied one level at a time, innermost first.
 * A scale of 1 leaves the length as it is.
 */
export function scaledAtFloat32(length: number, scale: number): number {
  return scale === 1 ? length : Math.fround(Math.fround(length) * Math.fround(scale))
}

/**
 * Whether two values are the same once their numbers are stored at single precision, as `.fig`
 * stores them. A length scaled in doubles, such as 12 × 1.6, misses the one Figma stored for it
 * by float noise, which is no change.
 */
export function sameAtFloat32(a: unknown, b: unknown): boolean {
  return isEqualWith(a, b, (x, y) =>
    typeof x === 'number' && typeof y === 'number' ? Math.fround(x) === Math.fround(y) : undefined
  )
}
