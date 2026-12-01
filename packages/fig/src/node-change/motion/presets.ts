import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import { guidSchema } from '../slides/schema'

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
