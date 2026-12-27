import * as v from 'valibot'

/**
 * A variant property's value for a use of a kit component: fixed, or read from an attribute of
 * what the use renders once mounted, as a radio's `data-state` says whether its group checks it.
 */
export const kitVariantValueSchema = v.union([
  v.string(),
  v.object({ attribute: v.string(), values: v.record(v.string(), v.string()) })
])
