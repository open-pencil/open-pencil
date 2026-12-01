import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import {
  MOTION_PRESET_KINDS,
  type MotionPreset,
  type MotionPresetSetting
} from '@open-pencil/scene-graph/motion'

import { float32Decimal } from '../basics'
import { guidSchema } from '../slides/schema'
import { easingFromKiwi } from '../variable/easing'

/**
 * Whether a record is part of a Figma motion preset: the preset's definition, a code component
 * Figma hosts, or an instance of it that a layer applies with its settings.
 */
export function isMotionPresetRecord(record: NodeChange): boolean {
  return (
    record.type === 'ANIMATION_PRESET_INSTANCE' ||
    (record.type === 'CODE_COMPONENT' && record.codeObjectType === 'ANIMATION_PRESET')
  )
}

const appliedPresetsSchema = v.looseObject({
  presets: v.array(
    v.looseObject({
      animationPresetId: v.optional(v.looseObject({ guid: v.optional(guidSchema) }))
    })
  )
})

/** The preset instances a layer applies, by their GUIDs. */
export function appliedMotionPresetIds(record: NodeChange): string[] {
  const parsed = v.safeParse(appliedPresetsSchema, record.animationPresets)
  if (!parsed.success) return []
  return parsed.output.presets.flatMap(({ animationPresetId }) =>
    animationPresetId?.guid ? [guidToString(animationPresetId.guid)] : []
  )
}

const backingSchema = v.looseObject({
  backingCodeComponentId: v.looseObject({
    guid: v.optional(guidSchema),
    assetRef: v.optional(v.looseObject({ key: v.string(), version: v.optional(v.string()) }))
  })
})

/** Whether a preset instance is backed by `definition`: by its GUID, or its key and version. */
export function presetBackedBy(instance: NodeChange, definition: NodeChange): boolean {
  const parsed = v.safeParse(backingSchema, instance)
  if (!parsed.success || definition.type !== 'CODE_COMPONENT') return false
  const { guid, assetRef } = parsed.output.backingCodeComponentId
  if (guid && definition.guid) return guidToString(guid) === guidToString(definition.guid)
  return (
    !!assetRef &&
    assetRef.key === definition.key &&
    (assetRef.version === undefined || assetRef.version === definition.version)
  )
}

/**
 * The saved preset records `written` layers apply and the archive did not write again: each
 * instance a layer names, and the definitions those instances are backed by.
 */
export function referencedMotionPresets(
  written: readonly NodeChange[],
  saved: readonly NodeChange[]
): NodeChange[] {
  const writtenIds = new Set(
    written.flatMap((record) => (record.guid ? [guidToString(record.guid)] : []))
  )
  const applied = new Set(written.flatMap(appliedMotionPresetIds))
  const instances = saved.filter(
    (record) =>
      record.type === 'ANIMATION_PRESET_INSTANCE' &&
      record.guid &&
      applied.has(guidToString(record.guid)) &&
      !writtenIds.has(guidToString(record.guid))
  )
  const definitions = saved.filter(
    (record) =>
      record.type === 'CODE_COMPONENT' &&
      !(record.guid && writtenIds.has(guidToString(record.guid))) &&
      instances.some((instance) => presetBackedBy(instance, record))
  )
  return [...definitions, ...instances]
}

/** A preset instance's record and the definition it is backed by, whole. */
export interface MotionPresetRecords {
  instance: NodeChange
  definition: NodeChange
}

/** Finds a preset instance's records by the instance's GUID. */
export type MotionPresetLookup = (instanceId: string) => MotionPresetRecords | undefined

const textDataSchema = v.looseObject({ characters: v.string() })
const settingValueSchema = v.looseObject({
  textDataValue: v.optional(textDataSchema),
  textValue: v.optional(v.string()),
  floatValue: v.optional(v.number()),
  boolValue: v.optional(v.boolean()),
  easingValue: v.optional(v.looseObject({ easingType: v.optional(v.string()) }))
})
const definitionsSchema = v.array(
  v.looseObject({
    id: guidSchema,
    name: v.string(),
    varValue: v.optional(v.looseObject({ value: v.optional(settingValueSchema) }))
  })
)
const assignmentsSchema = v.array(
  v.looseObject({
    defID: guidSchema,
    varValue: v.optional(v.looseObject({ value: v.optional(settingValueSchema) }))
  })
)

/** A preset setting as a record stores it: a choice or text, a number, a switch, or an easing. */
function settingValue(
  value: v.InferOutput<typeof settingValueSchema> | undefined
): MotionPresetSetting | undefined {
  if (!value) return undefined
  if (value.textDataValue) return value.textDataValue.characters
  if (value.textValue !== undefined) return value.textValue
  if (value.floatValue !== undefined) return float32Decimal(value.floatValue)
  if (value.boolValue !== undefined) return value.boolValue
  if (value.easingValue?.easingType) return easingFromKiwi(value.easingValue)
  return undefined
}

const KIND_PREFIX = 'motion.preset_name.'

/**
 * A preset as the scene graph keeps it: the kind its definition names, the definition's
 * defaults with the instance's settings over them, and its start on the timeline. Null for
 * records of a preset OpenPencil does not know.
 */
export function motionPresetFromRecords({
  instance,
  definition
}: MotionPresetRecords): MotionPreset | null {
  const name = typeof definition.name === 'string' ? definition.name : ''
  const kind = name.startsWith(KIND_PREFIX) ? name.slice(KIND_PREFIX.length) : ''
  if (!(MOTION_PRESET_KINDS as readonly string[]).includes(kind)) return null
  const definitions = v.safeParse(definitionsSchema, definition.componentPropDefs ?? [])
  const assignments = v.safeParse(assignmentsSchema, instance.componentPropAssignments ?? [])
  if (!definitions.success || !assignments.success) return null
  const settings: Record<string, MotionPresetSetting> = {}
  const names = new Map<string, string>()
  for (const property of definitions.output) {
    names.set(guidToString(property.id), property.name)
    const value = settingValue(property.varValue?.value)
    if (value !== undefined) settings[property.name] = value
  }
  for (const assignment of assignments.output) {
    const property = names.get(guidToString(assignment.defID))
    const value = settingValue(assignment.varValue?.value)
    if (property && value !== undefined) settings[property] = value
  }
  const offset = v.safeParse(v.union([v.bigint(), v.number()]), instance.timelineOffset)
  return {
    ...(instance.guid && { id: guidToString(instance.guid) }),
    kind: kind as MotionPreset['kind'],
    settings,
    offset: offset.success ? Number(offset.output) / 1_000_000 : 0
  }
}

/** The presets a layer applies, in its order, read through `lookup`. */
export function motionPresetsOf(record: NodeChange, lookup: MotionPresetLookup): MotionPreset[] {
  return appliedMotionPresetIds(record).flatMap((id) => {
    const records = lookup(id)
    return (records && motionPresetFromRecords(records)) ?? []
  })
}
