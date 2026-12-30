import { isPlainObject } from 'es-toolkit/predicate'

import type { VariableScope } from '@open-pencil/scene-graph'

/**
 * DESIGN.md (https://github.com/google-labs-code/design.md): a design system as Markdown whose
 * YAML front matter holds its tokens. These are the token sections it defines, in its order.
 */
export const DESIGN_MD_SECTIONS = ['colors', 'typography', 'rounded', 'spacing', 'motion'] as const

export type DesignSection = (typeof DESIGN_MD_SECTIONS)[number]

/** The spec version DESIGN.md files OpenPencil writes declare. */
export const DESIGN_MD_VERSION = 'alpha'

/** The one mode a DESIGN.md's collection has, named as a new collection's first mode is. */
export const DESIGN_MD_MODE = 'Mode 1'

/** Where lengths of each dimension section apply, as variable scopes. */
export const DIMENSION_SCOPES: Record<'rounded' | 'spacing', VariableScope[]> = {
  rounded: ['CORNER_RADIUS'],
  spacing: ['GAP']
}

/** The fields of a typography token, which make an object one and not a group. */
export const TYPOGRAPHY_FIELDS: ReadonlySet<string> = new Set([
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'letterSpacing',
  'fontFeature',
  'fontVariation'
])

/** The fields of a motion token, each a variable of its own. */
export const MOTION_FIELDS: ReadonlySet<string> = new Set(['duration', 'delay', 'timingFunction'])

/**
 * Whether `value` is a token of these fields and not a group: an object one of whose fields holds
 * a value. A group named after a field, such as `fontSize` for text styles named `fontSize/body`,
 * holds tokens under it, not a value.
 */
export function hasTokenFields(
  value: unknown,
  fields: ReadonlySet<string>
): value is Record<string, unknown> {
  return (
    isPlainObject(value) &&
    Object.entries(value).some(([key, entry]) => fields.has(key) && !isPlainObject(entry))
  )
}
