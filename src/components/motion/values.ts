import { panelNumber } from '@open-pencil/core/geometry'
import type { KeyableField } from '@open-pencil/scene-graph/motion'

/** Fields Motion shows as percentages of their own value. */
const PERCENT_FIELDS: ReadonlySet<KeyableField> = new Set(['opacity', 'scaleX', 'scaleY'])

/** Fields Motion shows in degrees. */
const DEGREE_FIELDS: ReadonlySet<KeyableField> = new Set([
  'rotation',
  'rotationX',
  'rotationY',
  'rotationZ'
])

/** How many of the units Motion shows one of a field's own is: 100 for a percentage. */
export const displayFactor = (field: KeyableField) => (PERCENT_FIELDS.has(field) ? 100 : 1)

/**
 * A field's value in the units Motion shows, rounded as the Design panel rounds: percentages
 * whole, the rest to two decimals, since a value mid-animation is rarely round.
 */
export function displayValue(field: KeyableField, value: number): number {
  const shown = value * displayFactor(field)
  return PERCENT_FIELDS.has(field) ? Math.round(shown) : panelNumber(shown)
}

/** A field's value as a row of the timeline reads it: 23%, 142.25, 45°. */
export function displayText(field: KeyableField, value: number): string {
  const shown = displayValue(field, value)
  if (PERCENT_FIELDS.has(field)) return `${shown}%`
  return DEGREE_FIELDS.has(field) ? `${shown}°` : String(shown)
}
