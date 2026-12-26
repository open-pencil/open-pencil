import * as v from 'valibot'

/** The longest component source a layer keeps, in characters. */
export const MAX_CODE_COMPONENT_SOURCE_LENGTH = 256_000

/** The frameworks a code component may be written for. */
export const CODE_COMPONENT_FRAMEWORKS = ['vue', 'react'] as const

export const codeComponentSchema = v.object({
  framework: v.picklist(CODE_COMPONENT_FRAMEWORKS),
  /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
  filename: v.pipe(v.string(), v.minLength(1), v.maxLength(255)),
  /** The component's source: one file that imports nothing but its framework. */
  source: v.pipe(v.string(), v.maxLength(MAX_CODE_COMPONENT_SOURCE_LENGTH)),
  /** The props this layer renders the component with, as plain data. */
  props: v.record(v.string(), v.unknown())
})

/** The name of the slot a layer is content of: `default`, or one the component names. */
export const codeSlotSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64))

/** A prop as a component declares it where it runs; a framework that declares none gives none. */
export const codeComponentPropSchema = v.object({
  name: v.string(),
  /** The constructors a value may be made by, such as `String` or `Number`. */
  types: v.array(v.string()),
  required: v.boolean(),
  /** The default, when it is plain data. */
  default: v.optional(v.unknown())
})

/**
 * What a code instance's sublayers were drawn from, `codeComponentKey` of its component then, and
 * the props the component declared when it rendered.
 */
export const codeRenderSchema = v.object({
  key: v.pipe(v.string(), v.hexadecimal(), v.length(64)),
  props: v.array(codeComponentPropSchema),
  /** The slots the component's source declared, in its order. */
  slots: v.optional(v.array(codeSlotSchema), [])
})

/**
 * Where in its component's source a rendered layer's element is written: its line and column,
 * both counted from one, as `line:column`.
 */
export const codeSourceSchema = v.pipe(v.string(), v.regex(/^[1-9]\d{0,6}:[1-9]\d{0,6}$/))

/** The component a code instance draws, and the props it draws it with. */
export type CodeComponent = v.InferOutput<typeof codeComponentSchema>
export type CodeComponentFramework = CodeComponent['framework']
export type CodeComponentProp = v.InferOutput<typeof codeComponentPropSchema>
export type CodeRender = v.InferOutput<typeof codeRenderSchema>
