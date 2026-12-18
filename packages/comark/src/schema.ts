import * as v from 'valibot'

/** The format a spec bundle is written in; a reader refuses others. */
export const SPEC_BUNDLE_FORMAT = 'openpencil.spec/1'

/** A token's value as a spec shows it: its text, and a colour's CSS colour for its swatch. */
const valueSchema = v.object({ text: v.string(), color: v.optional(v.string()) })

/** A `::tokens` table: its collection's name and modes, and a row of values per variable. */
const tableSchema = v.object({
  name: v.string(),
  modes: v.array(v.string()),
  rows: v.array(v.object({ name: v.string(), values: v.array(valueSchema) }))
})

/**
 * A spec as it renders outside the editor: its Markdown, and what its components show, which
 * only the document it was exported from knows. Tokens are keyed by the name a `:token` gives,
 * tables by the collection a `::tokens` names, and instances by `instanceKey` of their props,
 * each an image URL, such as a `data:` URL of the PNG the editor drew at twice the instance's size.
 */
export const specBundleSchema = v.object({
  format: v.literal(SPEC_BUNDLE_FORMAT),
  markdown: v.string(),
  tokens: v.record(v.string(), valueSchema),
  tables: v.record(v.string(), tableSchema),
  instances: v.record(v.string(), v.string())
})

export type SpecBundleValue = v.InferOutput<typeof valueSchema>
export type SpecBundleTable = v.InferOutput<typeof tableSchema>
export type SpecBundle = v.InferOutput<typeof specBundleSchema>
