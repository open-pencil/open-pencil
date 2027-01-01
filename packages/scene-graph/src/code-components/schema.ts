import * as v from 'valibot'

/** The longest component source a layer keeps, in characters. */
export const MAX_CODE_COMPONENT_SOURCE_LENGTH = 256_000

/** The framework a code component is written for. */
export const codeComponentFrameworkSchema = v.picklist(['vue', 'react'])

/** The longest address of a project's module, in characters. */
const MAX_CODE_MODULE_LENGTH = 2048

/** A module of a project as its dev server names it: a path from the server's root. */
export const codeModuleSchema = v.pipe(
  v.string(),
  v.startsWith('/'),
  v.maxLength(MAX_CODE_MODULE_LENGTH)
)

/** The name a module exports a component by, such as `CardHeader`. */
export const codeExportSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(255))

/** A component of a project: a module, and the name it exports it by when not by default. */
export const codeModuleExportSchema = v.object({
  module: codeModuleSchema,
  export: v.optional(codeExportSchema)
})

/** The longest address of a repository, in characters. */
const MAX_CODE_REPOSITORY_LENGTH = 2048

/**
 * Where the code of a drawn component is: the file, by its path from the repository's root such
 * as `src/ui/Button.tsx`, the name the file exports it by when not by default, and the
 * repository's address when the document is kept apart from it.
 */
export const codeLinkSchema = v.object({
  path: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_CODE_MODULE_LENGTH)),
  export: v.optional(codeExportSchema),
  repository: v.optional(v.pipe(v.string(), v.url(), v.maxLength(MAX_CODE_REPOSITORY_LENGTH)))
})

export const codeComponentSchema = v.object({
  framework: codeComponentFrameworkSchema,
  /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
  filename: v.pipe(v.string(), v.minLength(1), v.maxLength(255)),
  /**
   * The component's source: one file that imports nothing but its framework. Empty for a
   * component of a project (`module`), whose source is the project's own.
   */
  source: v.pipe(v.string(), v.maxLength(MAX_CODE_COMPONENT_SOURCE_LENGTH)),
  /**
   * The module the component is in a project, as the project's dev server names it, such as
   * `/src/components/Button.vue`. The project renders it, with its own styles and dependencies.
   */
  module: v.optional(codeModuleSchema),
  /** The name the module exports the component by; without it, the module's default export. */
  export: v.optional(codeExportSchema),
  /** The props this layer renders the component with, as plain data. */
  props: v.record(v.string(), v.unknown())
})

/** The name of the slot a layer is content of: `default`, or one the component names. */
export const codeSlotSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64))

/** A layer that is slot content, as its component lays it out: a box of the layer's size. */
export const codeSlotBoxSchema = v.object({
  /** The layer's id, or in a host's page the `id` of the element that stands in for it. */
  id: v.string(),
  slot: codeSlotSchema,
  width: v.number(),
  height: v.number()
})

/** A value a prop is picked from: a literal its type names. */
export const codePropOptionSchema = v.union([v.string(), v.number(), v.boolean()])

/** A prop as a component declares it where it runs; a framework that declares none gives none. */
export const codeComponentPropSchema = v.object({
  name: v.string(),
  /** The constructors a value may be made by, such as `String` or `Number`. */
  types: v.array(v.string()),
  required: v.boolean(),
  /** The default, when it is plain data. */
  default: v.optional(v.unknown()),
  /** The values it takes, when its type names each of them, as `'sm' | 'lg'` does. */
  options: v.optional(v.array(codePropOptionSchema))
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
export type CodeComponentFramework = v.InferOutput<typeof codeComponentFrameworkSchema>
export type CodeModuleExport = v.InferOutput<typeof codeModuleExportSchema>
export type CodeSlotBox = v.InferOutput<typeof codeSlotBoxSchema>
export type CodeComponentProp = v.InferOutput<typeof codeComponentPropSchema>
export type CodePropOption = v.InferOutput<typeof codePropOptionSchema>
export type CodeRender = v.InferOutput<typeof codeRenderSchema>
export type CodeLink = v.InferOutput<typeof codeLinkSchema>
