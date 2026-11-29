import * as v from 'valibot'

/** The protocol's version, carried by every message as its `openpencil` field. */
export const EMBED_PROTOCOL_VERSION = 1

const fileSchema = v.instance(File)
const noParamsSchema = v.optional(v.object({}), {})
const noResultSchema = v.optional(v.object({}), {})

/** A request's arguments and the answer it expects. */
export type MethodSpec = {
  params: v.GenericSchema<unknown, object>
  result: v.GenericSchema<unknown, object>
}
export type MethodSpecs = Record<string, MethodSpec>
export type EventSpecs = Record<string, v.GenericSchema<unknown, object>>

/** What the page asks of the frame. */
export const frameMethods = {
  /**
   * Answers once the frame listens, which is how the page knows it does. Every frame answers it,
   * whatever else it can do.
   */
  connect: { params: noParamsSchema, result: noResultSchema },
  /**
   * Opens `file` in the frame. With `save`, the document is the page's: saving it, from the
   * menu, the keyboard, autosave, or before closing, asks the page's `save` to keep the file.
   */
  open: {
    params: v.object({ file: fileSchema, save: v.optional(v.boolean(), false) }),
    result: noResultSchema
  },
  /** The open document as a `.fig` file, which the frame then counts as saved, as a download. */
  export: { params: noParamsSchema, result: v.object({ file: fileSchema }) }
} satisfies MethodSpecs

/** What the frame asks of the page. */
export const pageMethods = {
  /** Keeps the document's file. The frame counts the document saved once this answers. */
  save: { params: v.object({ file: fileSchema }), result: noResultSchema }
} satisfies MethodSpecs

/** What the frame tells the page. */
export const frameEvents = {
  /**
   * The frame has started listening, said once in case the page connected before it loaded: the
   * page then asks `connect` again.
   */
  ready: v.object({}),
  /** The frame shows a document, by its name. */
  opened: v.object({ name: v.string() }),
  /** The open document's edits are, or are no longer, unsaved. */
  edited: v.object({ edited: v.boolean() })
} satisfies EventSpecs

export type FrameMethods = typeof frameMethods
export type PageMethods = typeof pageMethods
export type FrameEvents = typeof frameEvents
