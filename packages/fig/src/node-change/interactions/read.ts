import { invert } from 'es-toolkit/object'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import type { VariableValue } from '@open-pencil/scene-graph'
import {
  PLAIN_TRIGGERS,
  POINTER_TRIGGERS,
  TRIGGER_DEVICES,
  type Interaction,
  type InteractionAction,
  type InteractionChange,
  type InteractionTransition,
  type InteractionTrigger,
  type LinkChange,
  type LinkNavigation,
  type LinkResets
} from '@open-pencil/scene-graph/interactions'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { SLIDE_TRANSITION_STYLES } from '@open-pencil/scene-graph/slides'
import { isRecord } from '@open-pencil/std/records'

import { float32Decimal } from '../basics'
import { easingFromAction, variableOf } from '../slides/motion'
import { guidSchema, motionEntries, variableDataSchema } from '../slides/schema'
import { variableValueFromKiwi } from '../variable/value'
import { isLinkChange } from './merge'

type RawRecord = Record<string, unknown>

/** Figma's record names for what a link does, by the plugin API's. */
export const NAVIGATION_TYPES = {
  NAVIGATE: 'NAVIGATE',
  OVERLAY: 'OVERLAY',
  SWAP: 'SWAP',
  CHANGE_TO: 'SWAP_STATE',
  SCROLL_TO: 'SCROLL_TO'
} as const satisfies Record<LinkNavigation, string>
const NAVIGATIONS: Record<string, LinkNavigation> = invert(NAVIGATION_TYPES)

/** The record fields that say what starts over on the screen a link opens. */
export const RESET_FIELDS = {
  preserveScroll: 'transitionPreserveScroll',
  resetScroll: 'transitionResetScrollPosition',
  resetComponents: 'transitionResetInteractiveComponents',
  resetVideo: 'transitionResetVideoPosition'
} as const satisfies Record<keyof LinkResets, string>

/** A drag, which the plugin API names differently from the record. */
export const DRAG_TRIGGER = 'DRAG'

const plainEventSchema = v.looseObject({
  interactionType: v.pipe(
    v.string(),
    v.transform((type) => (type === DRAG_TRIGGER ? 'ON_DRAG' : type)),
    v.picklist(PLAIN_TRIGGERS)
  )
})
const pointerEventSchema = v.looseObject({
  interactionType: v.picklist(POINTER_TRIGGERS),
  interactionDuration: v.optional(v.number(), 0)
})
const timeoutEventSchema = v.looseObject({
  interactionType: v.literal('AFTER_TIMEOUT'),
  transitionTimeout: v.optional(v.number(), 0),
  transitionTimeoutVar: v.optional(variableDataSchema)
})
const keyEventSchema = v.looseObject({
  interactionType: v.literal('ON_KEY_DOWN'),
  keyTrigger: v.looseObject({
    keyCodes: v.optional(v.array(v.number()), []),
    triggerDevice: v.optional(v.picklist(TRIGGER_DEVICES), 'KEYBOARD')
  })
})
const mediaEventSchema = v.looseObject({
  interactionType: v.literal('ON_MEDIA_HIT'),
  mediaHitTime: v.optional(v.number(), 0)
})
const eventSchema = v.variant('interactionType', [
  pointerEventSchema,
  timeoutEventSchema,
  keyEventSchema,
  mediaEventSchema
])

/** What a record's event starts on; one OpenPencil does not model is kept as it is. */
export function readTrigger(record: unknown): InteractionTrigger {
  const plain = v.safeParse(plainEventSchema, record)
  if (plain.success) return { type: plain.output.interactionType }
  const parsed = v.safeParse(eventSchema, record)
  if (!parsed.success) return unsupported(record)
  const event = parsed.output
  switch (event.interactionType) {
    case 'AFTER_TIMEOUT': {
      const timeoutVariableId = variableOf(event.transitionTimeoutVar)
      return {
        type: event.interactionType,
        timeout: float32Decimal(event.transitionTimeout),
        ...(timeoutVariableId && { timeoutVariableId })
      }
    }
    case 'ON_KEY_DOWN':
      return {
        type: event.interactionType,
        device: event.keyTrigger.triggerDevice,
        keyCodes: [...event.keyTrigger.keyCodes]
      }
    case 'ON_MEDIA_HIT':
      return { type: event.interactionType, time: float32Decimal(event.mediaHitTime) }
    default:
      return { type: event.interactionType, delay: float32Decimal(event.interactionDuration) }
  }
}

function unsupported(record: unknown): { type: 'UNSUPPORTED'; record: RawRecord } {
  return { type: 'UNSUPPORTED', record: isRecord(record) ? structuredClone(record) : {} }
}

/** The fields of a link's record a claim can change alone. */
const LINK_CHANGE_FIELDS = new Set<string>(['transitionNodeID', ...Object.values(RESET_FIELDS)])

/**
 * What a claim changes about the links of the interaction it names, or null for one that changes
 * more, such as how the link's screen comes in.
 */
export function readInteractionChange({ id, record }: SavedInteraction): InteractionChange | null {
  const links: LinkChange[] = []
  for (const action of Array.isArray(record.actions) ? record.actions : []) {
    if (!isRecord(action)) return null
    if (Object.keys(action).some((field) => !LINK_CHANGE_FIELDS.has(field))) return null
    const link = v.safeParse(linkSchema, action)
    if (!link.success) return null
    links.push({
      ...(link.output.transitionNodeID && { targetId: targetOf(link.output) }),
      ...readResets(link.output)
    })
  }
  return { id, links }
}

const vectorSchema = v.object({ x: v.number(), y: v.number() })
const linkSchema = v.looseObject({
  // A record of before Figma wrote connections names its target alone.
  connectionType: v.optional(v.literal('INTERNAL_NODE')),
  navigationType: v.optional(v.picklist(Object.values(NAVIGATION_TYPES)), 'NAVIGATE'),
  transitionNodeID: v.optional(guidSchema),
  transitionType: v.optional(
    v.picklist(['INSTANT_TRANSITION', 'SCROLL_ANIMATE', ...SLIDE_TRANSITION_STYLES]),
    'INSTANT_TRANSITION'
  ),
  ...motionEntries,
  transitionShouldSmartAnimate: v.optional(v.boolean()),
  overlayRelativePosition: v.optional(vectorSchema),
  extraScrollOffset: v.optional(vectorSchema),
  transitionPreserveScroll: v.optional(v.boolean()),
  transitionResetScrollPosition: v.optional(v.boolean()),
  transitionResetInteractiveComponents: v.optional(v.boolean()),
  transitionResetVideoPosition: v.optional(v.boolean())
})
type LinkRecord = v.InferOutput<typeof linkSchema>

function readTransition(record: LinkRecord): InteractionTransition | null {
  const style = record.transitionType
  if (style === 'INSTANT_TRANSITION' || style === 'NONE') return null
  const durationVariableId = variableOf(record.transitionDurationVar)
  const easingVariableId = variableOf(record.easingVar)
  return {
    style,
    duration: float32Decimal(record.transitionDuration),
    easing: easingFromAction(record.easingType, record.easingFunction),
    ...(durationVariableId && { durationVariableId }),
    ...(easingVariableId && { easingVariableId }),
    ...(record.transitionShouldSmartAnimate !== undefined && {
      matchLayers: record.transitionShouldSmartAnimate
    })
  }
}

function readResets(record: LinkRecord): LinkResets {
  const resets: LinkResets = {}
  for (const name of Object.keys(RESET_FIELDS) as (keyof LinkResets)[]) {
    const value = record[RESET_FIELDS[name]]
    if (value !== undefined) resets[name] = value
  }
  return resets
}

/** The layer a link's record goes to, or null for none. */
function targetOf({ transitionNodeID: guid }: LinkRecord): string | null {
  return guid && !isUnsetGuid(guid) ? guidToString(guid) : null
}

const readVector = ({ x, y }: Vector): Vector => ({ x: float32Decimal(x), y: float32Decimal(y) })

function readLink(record: RawRecord): InteractionAction {
  const parsed = v.safeParse(linkSchema, record)
  if (!parsed.success) return unsupported(record)
  const link = parsed.output
  const targetId = targetOf(link)
  // Without a connection or a target, nothing says the action is a link.
  if (link.connectionType === undefined && targetId === null) return unsupported(record)
  const { overlayRelativePosition: position, extraScrollOffset: offset } = link
  return {
    type: 'LINK',
    navigation: NAVIGATIONS[link.navigationType],
    targetId,
    transition: readTransition(link),
    ...(position && { overlayPosition: readVector(position) }),
    ...(offset && { scrollOffset: readVector(offset) }),
    ...readResets(link)
  }
}

/** The variable a reference names, once the load gave library references their records' GUIDs. */
function referencedVariable(reference: NodeChange['variableSetID']): string | undefined {
  return reference?.guid && guidToString(reference.guid)
}

/** Variable data's value, or undefined for one OpenPencil cannot read. */
function readValue(data: unknown): VariableValue | undefined {
  if (!isRecord(data)) return undefined
  try {
    return variableValueFromKiwi(data, referencedVariable)
  } catch {
    // The reader throws for what it cannot hold; the action is then kept as its record.
    return undefined
  }
}

const setVariableSchema = v.looseObject({
  targetVariable: v.optional(
    v.looseObject({ id: v.optional(v.looseObject({ guid: v.optional(guidSchema) })) })
  ),
  targetVariableData: v.optional(v.unknown())
})

function readSetVariable(record: RawRecord): InteractionAction {
  const parsed = v.safeParse(setVariableSchema, record)
  if (!parsed.success) return unsupported(record)
  const { targetVariable, targetVariableData } = parsed.output
  const variableId = referencedVariable(targetVariable?.id)
  // One naming something else, such as a layer's field, or a variable the file lacks.
  if (targetVariable && variableId === undefined) return unsupported(record)
  const value = targetVariableData === undefined ? null : readValue(targetVariableData)
  if (value === undefined) return unsupported(record)
  return { type: 'SET_VARIABLE', variableId: variableId ?? null, value }
}

const conditionalSchema = v.looseObject({
  conditionalActions: v.array(
    v.looseObject({
      condition: v.optional(v.unknown()),
      actions: v.optional(v.array(v.unknown()), [])
    })
  )
})

function readConditional(record: RawRecord): InteractionAction {
  const parsed = v.safeParse(conditionalSchema, record)
  if (!parsed.success) return unsupported(record)
  const blocks: Extract<InteractionAction, { type: 'CONDITIONAL' }>['blocks'] = []
  for (const { condition: data, actions } of parsed.output.conditionalActions) {
    const condition = data === undefined ? null : readValue(data)
    if (condition === undefined) return unsupported(record)
    blocks.push({ condition, actions: actions.map(readAction) })
  }
  return { type: 'CONDITIONAL', blocks }
}

const urlSchema = v.looseObject({
  connectionURL: v.optional(v.string(), ''),
  openUrlInNewTab: v.optional(v.boolean(), false)
})

/** What a record's action does; one OpenPencil does not model is kept as it is. */
export function readAction(record: unknown): InteractionAction {
  if (!isRecord(record)) return unsupported(record)
  switch (record.connectionType) {
    case undefined:
    case 'INTERNAL_NODE':
      return readLink(record)
    case 'BACK':
    case 'CLOSE':
      return { type: record.connectionType }
    case 'URL': {
      const parsed = v.safeParse(urlSchema, record)
      if (!parsed.success) return unsupported(record)
      return {
        type: 'URL',
        url: parsed.output.connectionURL,
        newTab: parsed.output.openUrlInNewTab
      }
    }
    case 'SET_VARIABLE':
      return readSetVariable(record)
    case 'CONDITIONAL':
      return readConditional(record)
    default:
      return unsupported(record)
  }
}

/** One of a layer's interactions as its record holds it. */
export interface SavedInteraction {
  readonly id: string
  /** The record marks the interaction as removed: from the layer, or by an instance's claim. */
  readonly removed: boolean
  readonly record: RawRecord
}

/** The entries of a record's `prototypeInteractions`; one without an id is named by its place. */
export function savedInteractions(records: unknown): SavedInteraction[] {
  if (!Array.isArray(records)) return []
  return records.flatMap((record: unknown, index) => {
    if (!isRecord(record)) return []
    const id = v.safeParse(guidSchema, record.id)
    return [
      {
        id: id.success ? guidToString(id.output) : `#${index}`,
        removed: record.isDeleted === true,
        record
      }
    ]
  })
}

function linkTargets(actions: unknown): string[] {
  return (Array.isArray(actions) ? actions : []).flatMap((action) => {
    const link = v.safeParse(linkSchema, action)
    return link.success ? (targetOf(link.output) ?? []) : []
  })
}

function variantTargets(actions: readonly InteractionAction[]): string[] {
  return actions.flatMap((action) => {
    if (action.type === 'CONDITIONAL')
      return action.blocks.flatMap((block) => variantTargets(block.actions))
    return action.type === 'LINK' && action.navigation === 'CHANGE_TO' && action.targetId !== null
      ? [action.targetId]
      : []
  })
}

/**
 * The variants a record's interactions change instances to. An instance's claim that only
 * changes a link does not say what the link does, so whatever it names is included.
 */
export function changeToTargets(records: unknown): string[] {
  return savedInteractions(records).flatMap((interaction) => {
    if (interaction.removed) return []
    if (isLinkChange(interaction.record)) return linkTargets(interaction.record.actions)
    return variantTargets(readInteraction(interaction).actions)
  })
}

/** An interaction as its record holds it, its links naming layers by their GUIDs. */
function readInteraction({ id, record }: SavedInteraction): Interaction {
  return {
    id,
    trigger: readTrigger(record.event),
    actions: Array.isArray(record.actions) ? record.actions.map(readAction) : []
  }
}

/**
 * The interactions a layer's record holds, without the ones it marks as removed, or `except`,
 * which something else reads.
 */
export function readInteractions(records: unknown, except?: unknown): Interaction[] {
  return savedInteractions(records)
    .filter(({ removed, record }) => !removed && record !== except)
    .map(readInteraction)
}
