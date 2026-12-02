import * as v from 'valibot'

/** The longest Markdown a spec keeps, in UTF-16 code units. */
export const MAX_SPEC_SOURCE_LENGTH = 1_000_000

/**
 * What a spec's block is, which decides the layer it is drawn as:
 * - prose (`heading`, `paragraph`, `list`, `quote`) is a text edited in place;
 * - `code` is a text in a code frame; `rule` a line;
 * - `instance` is an instance of the component its `::instance` names;
 * - `node` is a copy of the layer its `::node` names, kept in step as that layer changes;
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
  'node',
  'raw'
] as const

export type SpecBlockKind = (typeof SPEC_BLOCK_KINDS)[number]

const sourceSchema = v.pipe(v.string(), v.maxLength(MAX_SPEC_SOURCE_LENGTH))

/**
 * One block of a spec, on the sublayer that draws it: its kind and the Markdown it was written
 * as. A spec's Markdown is its blocks' in order; a block typed into records its new Markdown.
 */
export interface SpecBlock {
  kind: SpecBlockKind
  source: string
  /** The layer a node block's frame holds a copy of, which it keeps in step with. */
  target?: string
}

export const specBlockSchema: v.GenericSchema<unknown, SpecBlock> = v.object({
  kind: v.picklist(SPEC_BLOCK_KINDS),
  source: sourceSchema,
  target: v.optional(v.string())
})
