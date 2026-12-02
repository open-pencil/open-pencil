import * as v from 'valibot'

/** A token's value as a spec shows it: its text, and a colour's CSS colour for its swatch. */
export interface SpecBundleValue {
  text: string
  color?: string
}

/** A `::tokens` table: its collection's name and modes, and a row of values per variable. */
export interface SpecBundleTable {
  name: string
  modes: string[]
  rows: { name: string; values: SpecBundleValue[] }[]
}

/**
 * A spec as it renders outside the editor: its Markdown, and what its components show, which
 * only the document it was exported from knows. Tokens are keyed by the name a `:token` gives,
 * tables by the collection a `::tokens` names, and instances by `instanceKey` of their props,
 * each an image URL, such as a `data:` URL of the PNG the editor drew.
 */
export interface SpecBundle {
  format: typeof SPEC_BUNDLE_FORMAT
  markdown: string
  tokens: Record<string, SpecBundleValue>
  tables: Record<string, SpecBundleTable>
  instances: Record<string, string>
}

/** The format a spec bundle is written in; a reader refuses others. */
export const SPEC_BUNDLE_FORMAT = 'openpencil.spec/1'

const valueSchema = v.object({ text: v.string(), color: v.optional(v.string()) })

export const specBundleSchema: v.GenericSchema<unknown, SpecBundle> = v.object({
  format: v.literal(SPEC_BUNDLE_FORMAT),
  markdown: v.string(),
  tokens: v.record(v.string(), valueSchema),
  tables: v.record(
    v.string(),
    v.object({
      name: v.string(),
      modes: v.array(v.string()),
      rows: v.array(v.object({ name: v.string(), values: v.array(valueSchema) }))
    })
  ),
  instances: v.record(v.string(), v.string())
})
