import * as v from 'valibot'

/** The longest Markdown a spec keeps, in UTF-16 code units. */
export const MAX_SPEC_SOURCE_LENGTH = 1_000_000

/**
 * What a spec's block is, which decides the layer it is drawn as:
 * - prose (`heading`, `paragraph`, `list`, `quote`) is a text edited in place;
 * - `code` is a text in a code frame; `rule` a line;
 * - `instance` is an instance of the component its `::instance` names;
 * - `raw` is Markdown a spec has no layer for, such as a table or an unknown component, shown
 *   as its source and kept as written.
 */
export const SPEC_BLOCK_KINDS = [
  'heading',
  'paragraph',
  'list',
  'quote',
  'code',
  'rule',
  'instance',
  'raw'
] as const

export type SpecBlockKind = (typeof SPEC_BLOCK_KINDS)[number]

const sourceSchema = v.pipe(v.string(), v.maxLength(MAX_SPEC_SOURCE_LENGTH))

/** A spec's own Markdown, on the SPEC node. */
export interface SpecContent {
  source: string
}

export const specContentSchema: v.GenericSchema<unknown, SpecContent> = v.object({
  source: sourceSchema
})

/**
 * One block of a spec, on the sublayer that draws it: its kind and the Markdown it was written
 * as, which the spec's Markdown repeats until the block is edited.
 */
export interface SpecBlock {
  kind: SpecBlockKind
  source: string
}

export const specBlockSchema: v.GenericSchema<unknown, SpecBlock> = v.object({
  kind: v.picklist(SPEC_BLOCK_KINDS),
  source: sourceSchema
})
