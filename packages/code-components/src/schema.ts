/**
 * The messages the editor and a component host frame exchange. Each side parses what it
 * receives, as a message can come from any frame or script.
 */
import * as v from 'valibot'

import {
  codeComponentPropSchema,
  type CodeComponentProp
} from '@open-pencil/scene-graph/code-components'
import { DEADLINE_MS } from '@open-pencil/std/timing'

export const HOST_READY = 'open-pencil-component-host-ready'
export const HOST_REQUEST = 'open-pencil-component-host-request'
export const HOST_RESULT = 'open-pencil-component-host-result'
export const HOST_CHANGED = 'open-pencil-component-host-changed'
export const HOST_ESCAPE = 'open-pencil-component-host-escape'
export const HOST_WHEEL = 'open-pencil-component-host-wheel'
export const HOST_SLOTS = 'open-pencil-component-host-slots'

/** The longest address of a module a host imports a component from, in characters. */
const MAX_MODULE_LENGTH = 2048

/** The longest name a module exports a component by, in characters. */
const MAX_EXPORT_LENGTH = 255

export const componentFrameworkSchema = v.picklist(['vue', 'react'])
export type ComponentFramework = v.InferOutput<typeof componentFrameworkSchema>

const propsSchema = v.record(v.string(), v.unknown())

/** A module of a project, as its host's own server names it, such as `/src/Button.vue`. */
const moduleSchema = v.pipe(v.string(), v.maxLength(MAX_MODULE_LENGTH))

/** The name a module exports a component by. */
const exportSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_EXPORT_LENGTH))

/** A component a project offers: a module's default export, or the one it exports by a name. */
export const projectComponentSchema = v.object({
  module: moduleSchema,
  export: v.optional(exportSchema),
  framework: componentFrameworkSchema,
  /** Its file's name, which it is listed by. */
  filename: v.string()
})
export type ProjectComponent = v.InferOutput<typeof projectComponentSchema>

/**
 * A layer that is slot content: the component lays out an element of its size in its place, and
 * what it rendered says where that element went.
 */
const slotBoxSchema = v.object({
  /** The slot it is content of; `default` for the unnamed one. */
  slot: v.string(),
  /** The `id` its element takes. */
  id: v.string(),
  width: v.number(),
  height: v.number()
})
export type SlotBox = v.InferOutput<typeof slotBoxSchema>
const slotsSchema = v.optional(v.array(slotBoxSchema), [])
/**
 * Whether the frame reads what the component rendered and answers with it. A frame that shows the
 * component live answers without: reading lays a copy out beside it for a moment.
 */
const readsSchema = v.optional(v.boolean(), true)

/** A prop as the component declares it at run time; a framework that declares none gives none. */
export type ComponentProp = CodeComponentProp

const rectSchema = v.object({
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number()
})
const styleSchema = v.record(v.string(), v.string())

/** A run of text an element holds, with the boxes of its lines where the frame laid them out. */
const snapshotTextSchema = v.object({
  type: v.literal('text'),
  text: v.string(),
  lines: v.optional(v.array(rectSchema)),
  lineStarts: v.optional(v.array(v.number()))
})

/** A picture an element shows, as the frame that rendered it read it. */
const pictureSchema = v.object({
  url: v.string(),
  bytes: v.custom<Uint8Array>((value) => value instanceof Uint8Array),
  contentType: v.optional(v.string())
})
type SnapshotPicture = v.InferOutput<typeof pictureSchema>

/**
 * An element as the frame read it: what a browser's styles and layout say and the pictures it
 * shows, and nothing else.
 */
interface SnapshotElement {
  type: 'element'
  tagName: string
  attrs: Record<string, string>
  children: SnapshotNode[]
  inlineStyle?: Record<string, string>
  computedStyle?: Record<string, string>
  layout?: v.InferOutput<typeof layoutSchema>
  image?: SnapshotPicture
  backgroundImages?: SnapshotPicture[]
  maskImage?: SnapshotPicture
}
type SnapshotNode = SnapshotElement | v.InferOutput<typeof snapshotTextSchema>

const layoutSchema = v.object({
  box: rectSchema,
  fragments: v.optional(v.array(rectSchema)),
  lines: v.optional(v.array(rectSchema))
})
const snapshotElementSchema: v.GenericSchema<SnapshotElement> = v.object({
  type: v.literal('element'),
  tagName: v.string(),
  attrs: styleSchema,
  children: v.array(v.lazy(() => snapshotNodeSchema)),
  inlineStyle: v.optional(styleSchema),
  computedStyle: v.optional(styleSchema),
  layout: v.optional(layoutSchema),
  image: v.optional(pictureSchema),
  backgroundImages: v.optional(v.array(pictureSchema)),
  maskImage: v.optional(pictureSchema)
})
const snapshotNodeSchema: v.GenericSchema<SnapshotNode> = v.union([
  snapshotElementSchema,
  snapshotTextSchema
])

/**
 * What a mounted component rendered, as the frame read it where it runs: a styled document whose
 * elements carry their computed styles and boxes. A component's own script shares the frame, so
 * only the fields a read gives are taken from a message; anything else on it is dropped.
 */
const componentSnapshotSchema = v.object({
  type: v.literal('document'),
  children: v.array(snapshotNodeSchema)
})
export type ComponentSnapshot = v.InferOutput<typeof componentSnapshotSchema>

const actionSchema = v.variant('action', [
  v.object({
    action: v.literal('mount'),
    /** The mount the later actions name. */
    mount: v.string(),
    framework: componentFrameworkSchema,
    /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
    filename: v.string(),
    /** The file's text, for a host that compiles what it is sent. */
    source: v.optional(v.string()),
    /**
     * The module that exports the component, as the host's own server names it, such as
     * `/src/components/Button.vue`, for a host that runs a project's modules.
     */
    module: v.optional(moduleSchema),
    /** The name the module exports the component by; without it, its default export. */
    export: v.optional(exportSchema),
    props: propsSchema,
    slots: slotsSchema,
    reads: readsSchema
  }),
  v.object({
    action: v.literal('update'),
    mount: v.string(),
    props: propsSchema,
    slots: slotsSchema,
    reads: readsSchema
  }),
  v.object({ action: v.literal('unmount'), mount: v.string() }),
  /** Asks which components the host offers; one that compiles what it is sent offers none. */
  v.object({ action: v.literal('list') })
])
export type HostAction = v.InferInput<typeof actionSchema>
/**
 * How long the editor waits for a request's answer, and the frame works on it. A project's list
 * is the first thing asked of its server, which may still be bundling the project then.
 */
export function requestDeadline(request: Pick<HostAction, 'action'>): number {
  return request.action === 'list' ? DEADLINE_MS.slowRequest : DEADLINE_MS.request
}
/** A request to mount a component, as a host reads it. */
export type MountAction = Extract<v.InferOutput<typeof actionSchema>, { action: 'mount' }>

/** A message the editor sends the frame. */
export const hostRequestSchema = v.object({
  type: v.literal(HOST_REQUEST),
  id: v.string(),
  request: actionSchema
})

const resultSchema = v.variant('ok', [
  v.object({
    type: v.literal(HOST_RESULT),
    id: v.string(),
    ok: v.literal(true),
    /** What a mount or update rendered; an unmount has none. */
    snapshot: v.optional(componentSnapshotSchema),
    props: v.optional(v.array(codeComponentPropSchema)),
    /** The slots the component's source declares; a framework whose source names none gives none. */
    slots: v.optional(v.array(v.string())),
    /** The components the host offers, in answer to a request for them. */
    components: v.optional(v.array(projectComponentSchema))
  }),
  v.object({
    type: v.literal(HOST_RESULT),
    id: v.string(),
    ok: v.literal(false),
    error: v.string(),
    /** The props a component that failed to mount declares, where its framework declares any. */
    props: v.optional(v.array(codeComponentPropSchema))
  })
])
export type HostResult = v.InferOutput<typeof resultSchema>
/** A request the frame carried out. */
export type HostSuccess = Extract<HostResult, { ok: true }>

/**
 * A wheel gesture over a component shown live that the component left alone, as `WheelEvent`
 * takes it, with its place in the frame's viewport. The editor pans and zooms with it.
 */
const hostWheelSchema = v.object({
  deltaX: v.number(),
  deltaY: v.number(),
  deltaMode: v.number(),
  clientX: v.number(),
  clientY: v.number(),
  ctrlKey: v.boolean(),
  metaKey: v.boolean(),
  shiftKey: v.boolean(),
  altKey: v.boolean()
})
export type HostWheel = v.InferOutput<typeof hostWheelSchema>

/** Where the element that stands in for a slot layer is now, in the frame's viewport. */
const slotPlaceSchema = v.object({ id: v.string(), x: v.number(), y: v.number() })
export type SlotPlace = v.InferOutput<typeof slotPlaceSchema>

/** A message the frame sends the editor. */
export const hostFrameMessageSchema = v.variant('type', [
  v.object({ type: v.literal(HOST_READY) }),
  /** What the frame's components render from changed, as a project's files do while it runs. */
  v.object({ type: v.literal(HOST_CHANGED) }),
  /** Escape pressed in a component shown live, which the component left alone. */
  v.object({ type: v.literal(HOST_ESCAPE) }),
  v.object({ type: v.literal(HOST_WHEEL), ...hostWheelSchema.entries }),
  /** The slot content components shown live show now; content left out is not shown. */
  v.object({ type: v.literal(HOST_SLOTS), places: v.array(slotPlaceSchema) }),
  resultSchema
])
export type HostFrameMessage = v.InferOutput<typeof hostFrameMessageSchema>

/** The settings a project's dev server writes into its host page. */
export const projectHostConfigSchema = v.object({
  /** Origins of editors the page answers, besides pages this computer serves to itself. */
  editors: v.array(v.string()),
  /** The server's public base path, such as `/` or `/app/`, which its modules are served under. */
  base: v.optional(v.string(), '/')
})

/** The modules a project's host page offers as components, as the page's own script lists them. */
export const projectModulesSchema = v.array(moduleSchema)

/** The names each of a project's modules may export a component by, as its dev server reads them. */
export const projectExportsSchema = v.record(moduleSchema, v.array(exportSchema))

/** A component a project's host page asks its dev server about. */
export const projectPropsRequestSchema = v.object({
  module: moduleSchema,
  export: v.optional(exportSchema)
})

/** The props a component's types declare, as its dev server reads them. */
export const projectPropsSchema = v.array(codeComponentPropSchema)

/** The kinds of value a project says a prop takes. */
const PROP_TYPES = ['string', 'number', 'boolean', 'array', 'object'] as const

/** The constructor that makes each kind of value, which a declared prop names its types by. */
export const PROP_TYPE_CONSTRUCTORS: Record<(typeof PROP_TYPES)[number], string> = {
  string: 'String',
  number: 'Number',
  boolean: 'Boolean',
  array: 'Array',
  object: 'Object'
}

const propConfigSchema = v.object({
  /** The kind of value it takes, which says how the editor's panel edits it. */
  type: v.optional(v.picklist(PROP_TYPES)),
  /** The values it is picked from, such as the sizes a button comes in. */
  options: v.optional(v.array(v.union([v.string(), v.number(), v.boolean()]))),
  /** Whether the component renders nothing sensible without it. */
  required: v.optional(v.boolean()),
  /** What the component renders with on the canvas until the prop is set there. */
  default: v.optional(v.unknown())
})

const componentConfigSchema = v.object({
  /** The props the editor's panel lists for the component, by name. */
  props: v.optional(v.record(v.string(), propConfigSchema), {})
})

/**
 * What a project says of its components for the canvas, in its setup module's `components`
 * export: each by its module as the dev server names it, such as `/src/components/Card.tsx`, or
 * by the module and the name it exports the component by, such as `/src/ui/card.tsx#CardTitle`.
 */
export const componentsConfigSchema = v.record(v.string(), componentConfigSchema)
export type ComponentsConfig = v.InferInput<typeof componentsConfigSchema>
export type ComponentConfig = v.InferOutput<typeof componentConfigSchema>
