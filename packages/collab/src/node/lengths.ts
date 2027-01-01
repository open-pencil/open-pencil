// Underline lengths as rooms held them before they had a unit: plain numbers, in pixels.
import { isPlainObject } from 'es-toolkit'

import { pixelLength } from '@open-pencil/scene-graph/text'

const DECORATION_LENGTHS = new Set(['textDecorationThickness', 'textUnderlineOffset'])

function withLengths(fields: Record<PropertyKey, unknown>): Record<PropertyKey, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([field, value]) => [field, readDecorationLengths(field, value)])
  )
}

/**
 * A layer's `field` as a room holds it, with underline lengths saved as plain numbers read in
 * pixels, on the text itself and on its style runs. Any other value is returned as it is.
 */
export function readDecorationLengths(field: string, value: unknown): unknown {
  if (DECORATION_LENGTHS.has(field)) return typeof value === 'number' ? pixelLength(value) : value
  if (field !== 'styleRuns' || !Array.isArray(value)) return value
  return value.map((run: unknown) =>
    isPlainObject(run) && isPlainObject(run.style) ? { ...run, style: withLengths(run.style) } : run
  )
}
