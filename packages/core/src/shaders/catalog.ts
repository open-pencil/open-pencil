import * as v from 'valibot'

/** The anchors a shape's `origin` prop names, which its position and size are measured from. */
export const SHADER_ORIGINS = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
] as const

/** What one field of a list prop's items holds, as the library describes it. */
export type ShaderListItemKind = 'position' | 'color' | 'number' | 'boolean'

/** A prop of a shader component, as the `shaders` library's controls describe it. */
export type ShaderPropControl = { key: string; label: string; group: string; default: unknown } & (
  | { kind: 'range'; min: number; max: number; step: number }
  | { kind: 'color' }
  | { kind: 'select'; options: { label: string; value: string | number }[] }
  | { kind: 'checkbox' }
  /** A point in the layer, `{ x, y }` from 0 to 1 across and down. */
  | { kind: 'position' }
  | { kind: 'text' }
  /** A gradient's color stops, edited as a gradient fill's are; set, they replace its group's colors. */
  | { kind: 'stops' }
  /** A list of items, each with the fields `item` names, such as lights with a place and a color. */
  | { kind: 'list'; item: Record<string, ShaderListItemKind> }
  /** Shapes, uploads, and the like, edited in the preset's JSON. */
  | { kind: 'other' }
)

/** How a prop maps to a side of the box a component draws in, as the library's own editor drags it. */
export type ShaderBindingUnit =
  | 'position-x'
  | 'position-y'
  | 'half-canvas-height'
  | 'canvas-height'
  | 'degrees'

export interface ShaderBinding {
  prop: string
  as: ShaderBindingUnit
}

/** The props a component's box is placed, sized, and turned by, which the canvas drags. */
export type ShaderBindings = Partial<
  Record<'x' | 'y' | 'width' | 'height' | 'rotation', ShaderBinding>
>

/** A component the `shaders` library draws, with the controls of its props. */
export interface ShaderDefinition {
  name: string
  category: string
  description: string
  /** Whether it changes what is drawn beneath it, such as a blur, rather than drawing its own. */
  filter: boolean
  props: ShaderPropControl[]
  bindings: ShaderBindings
}

const labelSchema = v.optional(v.string())
const uiTypes = (...types: string[]) =>
  v.union([
    v.picklist(types),
    v.pipe(
      v.array(v.string()),
      v.check((list) => types.includes(list[0] ?? ''))
    )
  ])

const rangeUISchema = v.object({
  type: uiTypes('range'),
  min: v.number(),
  max: v.number(),
  step: v.optional(v.number()),
  label: labelSchema,
  group: v.optional(v.string())
})
const selectUISchema = v.object({
  type: uiTypes('select'),
  options: v.array(v.object({ label: v.string(), value: v.union([v.string(), v.number()]) })),
  label: labelSchema,
  group: v.optional(v.string())
})
const plainUISchema = v.object({
  type: uiTypes('color', 'checkbox', 'position', 'text'),
  label: labelSchema,
  group: v.optional(v.string())
})
const originUISchema = v.object({
  type: uiTypes('origin'),
  label: labelSchema,
  group: v.optional(v.string())
})
const stopsUISchema = v.object({ type: uiTypes('gradient-stops'), group: v.optional(v.string()) })
const listUISchema = v.object({
  type: uiTypes('list'),
  label: labelSchema,
  group: v.optional(v.string()),
  item: v.record(
    v.string(),
    v.object({ kind: v.picklist(['position', 'color', 'number', 'boolean']) })
  )
})
const propMetadataSchema = v.object({
  ui: v.optional(v.unknown()),
  default: v.optional(v.unknown())
})

const bindingSchema = v.object({
  prop: v.string(),
  as: v.picklist(['position-x', 'position-y', 'half-canvas-height', 'canvas-height', 'degrees'])
})
const definitionSchema = v.object({
  boundingBoxDeclaration: v.optional(
    v.object({
      propBindings: v.optional(
        v.object({
          x: v.optional(bindingSchema),
          y: v.optional(bindingSchema),
          width: v.optional(bindingSchema),
          height: v.optional(bindingSchema),
          rotation: v.optional(bindingSchema)
        })
      )
    })
  )
})

/** Words a camel-cased or kebab-cased name is made of, for a prop or option without a label. */
const words = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/-/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())

function control(key: string, metadata: unknown): ShaderPropControl | null {
  const parsed = v.safeParse(propMetadataSchema, metadata)
  if (!parsed.success) return null
  const { ui } = parsed.output
  const base = { key, default: parsed.output.default }
  const range = v.safeParse(rangeUISchema, ui)
  if (range.success) {
    const { min, max, step = (max - min) / 100 } = range.output
    return {
      ...base,
      label: range.output.label ?? words(key),
      group: range.output.group ?? '',
      kind: 'range',
      min,
      max,
      step
    }
  }
  const select = v.safeParse(selectUISchema, ui)
  if (select.success) {
    const { options } = select.output
    return {
      ...base,
      label: select.output.label ?? words(key),
      group: select.output.group ?? '',
      kind: 'select',
      options
    }
  }
  // An origin names the anchor a shape is measured from, one of nine, so it is chosen like one.
  const origin = v.safeParse(originUISchema, ui)
  if (origin.success) {
    return {
      ...base,
      label: origin.output.label ?? words(key),
      group: origin.output.group ?? '',
      kind: 'select',
      options: SHADER_ORIGINS.map((value) => ({ label: words(value), value }))
    }
  }
  const plain = v.safeParse(plainUISchema, ui)
  if (plain.success) {
    const [kind] = [plain.output.type].flat() as ('color' | 'checkbox' | 'position' | 'text')[]
    return {
      ...base,
      label: plain.output.label ?? words(key),
      group: plain.output.group ?? '',
      kind
    }
  }
  const stops = v.safeParse(stopsUISchema, ui)
  if (stops.success)
    return { ...base, label: words(key), group: stops.output.group ?? '', kind: 'stops' }
  const list = v.safeParse(listUISchema, ui)
  if (list.success) {
    const item = Object.fromEntries(
      Object.entries(list.output.item).map(([field, { kind }]) => [field, kind])
    )
    return {
      ...base,
      label: list.output.label ?? words(key),
      group: list.output.group ?? '',
      kind: 'list',
      item
    }
  }
  return { ...base, label: words(key), group: '', kind: 'other' }
}

const registryEntrySchema = v.object({
  name: v.string(),
  category: v.string(),
  description: v.optional(v.string()),
  requiresChild: v.optional(v.boolean()),
  propsMetadata: v.optional(v.record(v.string(), v.unknown())),
  definition: v.optional(v.unknown())
})

/** A component's name in words, `FilmGrain` as Film grain, as the properties panel names them. */
export function shaderEffectLabel(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/ ([A-Z])(?=[a-z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`)
}

let catalog: Promise<ShaderDefinition[]> | null = null
let loaded: ShaderDefinition[] | null = null

/** The catalog once something has loaded it, which code that cannot wait reads; null before. */
export function loadedShaderCatalog(): ShaderDefinition[] | null {
  return loaded
}

/**
 * Every component the `shaders` library draws, by name. The registry is large, so it is loaded
 * the first time something asks for it and kept for the session.
 */
export function loadShaderCatalog(): Promise<ShaderDefinition[]> {
  catalog ??= import('shaders/registry')
    .then(({ getAllShaders }) =>
      getAllShaders().flatMap((entry) => {
        const parsed = v.safeParse(registryEntrySchema, entry)
        if (!parsed.success) return []
        const {
          name,
          category,
          description = '',
          requiresChild = false,
          propsMetadata = {}
        } = parsed.output
        const props = Object.entries(propsMetadata).flatMap(([key, metadata]) => {
          const item = control(key, metadata)
          return item ? [item] : []
        })
        const definition = v.safeParse(definitionSchema, parsed.output.definition)
        const bindings = definition.success
          ? (definition.output.boundingBoxDeclaration?.propBindings ?? {})
          : {}
        return [{ name, category, description, filter: requiresChild, props, bindings }]
      })
    )
    .then((definitions) => {
      loaded = definitions
      return definitions
    })
  return catalog
}
