import { isEqualWith } from 'es-toolkit/predicate'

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
