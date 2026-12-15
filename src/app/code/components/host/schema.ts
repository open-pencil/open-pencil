/**
 * The messages the editor and a component host frame exchange. Each side parses what it
 * receives, as a message can come from any frame or script.
 */
import * as v from 'valibot'

import {
  codeComponentPropSchema,
  type CodeComponentProp
} from '@open-pencil/scene-graph/code-components'

export const HOST_READY = 'open-pencil-component-host-ready'
export const HOST_REQUEST = 'open-pencil-component-host-request'
export const HOST_RESULT = 'open-pencil-component-host-result'

export const componentFrameworkSchema = v.picklist(['vue', 'react'])
export type ComponentFramework = v.InferOutput<typeof componentFrameworkSchema>

const propsSchema = v.record(v.string(), v.unknown())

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

/** A prop as the component declares it at run time; a framework that declares none gives none. */
export type ComponentProp = CodeComponentProp

/** A mounted component as static markup: what it rendered and every style rule in its document. */
const componentSnapshotSchema = v.object({ html: v.string(), css: v.string() })
export type ComponentSnapshot = v.InferOutput<typeof componentSnapshotSchema>

const actionSchema = v.variant('action', [
  v.object({
    action: v.literal('mount'),
    /** The mount the later actions name. */
    mount: v.string(),
    framework: componentFrameworkSchema,
    /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
    filename: v.string(),
    source: v.string(),
    props: propsSchema,
    slots: slotsSchema
  }),
  v.object({
    action: v.literal('update'),
    mount: v.string(),
    props: propsSchema,
    slots: slotsSchema
  }),
  v.object({ action: v.literal('unmount'), mount: v.string() })
])
export type HostAction = v.InferInput<typeof actionSchema>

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
    slots: v.optional(v.array(v.string()))
  }),
  v.object({
    type: v.literal(HOST_RESULT),
    id: v.string(),
    ok: v.literal(false),
    error: v.string()
  })
])
export type HostResult = v.InferOutput<typeof resultSchema>
/** A request the frame carried out. */
export type HostSuccess = Extract<HostResult, { ok: true }>

/** A message the frame sends the editor. */
export const hostFrameMessageSchema = v.variant('type', [
  v.object({ type: v.literal(HOST_READY) }),
  resultSchema
])
