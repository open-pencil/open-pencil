import { dimension } from '../values'

/** The size percentages in a transform resolve against: the element's border box. */
export interface CSSTransformBox {
  width: number
  height: number
}

const DEGREES: Partial<Record<string, number>> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360
}

/** An angle in degrees; a bare zero counts, as CSS allows. Null for anything else. */
export function angle(value: string): number | null {
  const parsed = dimension(value.trim())
  if (!parsed) return null
  if (parsed.unit === '') return parsed.number === 0 ? 0 : null
  const degrees = DEGREES[parsed.unit]
  return degrees === undefined ? null : parsed.number * degrees
}

/** A length in pixels, a percentage of `extent`, or null for units this cannot resolve. */
export function length(value: string, extent: number): number | null {
  const parsed = dimension(value.trim())
  if (!parsed) return null
  if (parsed.unit === '%') return (parsed.number / 100) * extent
  return parsed.unit === 'px' || (parsed.unit === '' && parsed.number === 0) ? parsed.number : null
}

/** A length along the z axis, which a percentage never is. */
export function depth(value: string): number | null {
  return value.trim().endsWith('%') ? null : length(value, 0)
}

/** A plain number, or a percentage as a fraction, as `scale` takes them. */
export function factor(value: string): number | null {
  const parsed = dimension(value.trim())
  if (!parsed) return null
  if (parsed.unit === '%') return parsed.number / 100
  return parsed.unit === '' ? parsed.number : null
}

/** Every value as a plain number, or null when one is not. */
export function numbers(values: string[]): number[] | null {
  const parsed = values.map(Number)
  return parsed.every(Number.isFinite) ? parsed : null
}
