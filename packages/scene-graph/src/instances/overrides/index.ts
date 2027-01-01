import { STYLE_LINK_FIELDS } from '#scene-graph/fields/styles'
import { mapInteractionClaim } from '#scene-graph/interactions/claims'
import type { Interaction, InteractionChange } from '#scene-graph/interactions/types'
import { remapStyleRunReferences } from '#scene-graph/text/references'
import type { SceneNode, StyleRun } from '#scene-graph/types'
import { mapKeys, mapValues, omitBy } from 'es-toolkit/object'

import { isRecord } from '@open-pencil/std/records'

import { overridePathKey, parseOverridePathKey } from '../layer-ids'
import { overriddenInteractionId } from './interactions'

export { interactionOverrideField } from './interactions'
export { overriddenPluginDataEntry, pluginDataOverrideField } from './plugin-data'
export { missingComponentSwap, swappedInMissingComponent } from './missing-swap'

export type InstanceOverrideField = string

/**
 * A layer an instance overrides: the path of component layer ids from the instance down
 * (`layer-ids.ts`), or an empty path for the instance itself.
 */
export type OverridePath = readonly string[]

/**
 * What an instance changes from its component. `self` holds the instance's own fields; `layers`
 * holds the fields of the layers inside it, keyed by `overridePathKey` of their path, including
 * layers inside nested instances. Only the outermost instance records overrides; copies of
 * nested instances hold none of their own.
 */
export interface InstanceOverrideState {
  self: Map<InstanceOverrideField, unknown>
  layers: Map<string, Map<InstanceOverrideField, unknown>>
  /**
   * Overrides recorded before copies were named by their paths, keyed by the copies' own ids.
   * `migrateInstanceLayers` moves them to `layers` and removes this.
   */
  legacyCopies?: Map<string, Map<InstanceOverrideField, unknown>>
}

const BINDING_OVERRIDE_PREFIX = 'boundVariables/'

/**
 * The override field that claims a layer's binding of `field`, which keeps that binding, or its
 * absence, through a sync. `boundVariables` alone claims every binding of the layer.
 */
export function bindingOverrideField(field: string): InstanceOverrideField {
  return `${BINDING_OVERRIDE_PREFIX}${field}`
}

/** The binding field an override field claims, or null for an override of anything else. */
export function overriddenBindingField(field: InstanceOverrideField): string | null {
  return field.startsWith(BINDING_OVERRIDE_PREFIX)
    ? field.slice(BINDING_OVERRIDE_PREFIX.length)
    : null
}

/**
 * Whether overrides claim every binding of a layer: `boundVariables` alone does, but beside a
 * claim on one binding it only marks that the layer has bindings of its own, so the others keep
 * following the component.
 */
export function claimsEveryBinding(fields: Iterable<InstanceOverrideField>): boolean {
  let whole = false
  for (const field of fields) {
    if (field === 'boundVariables') whole = true
    else if (overriddenBindingField(field) !== null) return false
  }
  return whole
}

export function createInstanceOverrideState(): InstanceOverrideState {
  return { self: new Map(), layers: new Map() }
}

export interface SerializedOverrideValue {
  defined: boolean
  value?: unknown
}

export interface SerializedInstanceOverrideState {
  self: Array<[InstanceOverrideField, SerializedOverrideValue]>
  layers: Array<[string, Array<[InstanceOverrideField, SerializedOverrideValue]>]>
}

function serializeOverrideValue(value: unknown): SerializedOverrideValue {
  return value === undefined ? { defined: false } : { defined: true, value }
}

function deserializeOverrideValue(value: unknown): { valid: boolean; value: unknown } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, value: undefined }
  }
  if (!('defined' in value) || typeof value.defined !== 'boolean') {
    return { valid: false, value: undefined }
  }
  if (value.defined) {
    return 'value' in value
      ? { valid: true, value: value['value'] }
      : { valid: false, value: undefined }
  }
  return { valid: true, value: undefined }
}

function deserializeEntries(value: unknown): Map<InstanceOverrideField, unknown> {
  const result = new Map<InstanceOverrideField, unknown>()
  if (!Array.isArray(value)) return result
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') continue
    const decoded = deserializeOverrideValue(entry[1])
    if (decoded.valid) result.set(entry[0], decoded.value)
  }
  return result
}

export function serializeInstanceOverrideState(
  state: InstanceOverrideState
): SerializedInstanceOverrideState {
  return {
    self: [...state.self].map(([field, value]) => [field, serializeOverrideValue(value)]),
    layers: [...state.layers].map(([path, fields]) => [
      path,
      [...fields].map(([field, value]) => [field, serializeOverrideValue(value)])
    ])
  }
}

export function deserializeInstanceOverrideState(state: unknown): InstanceOverrideState {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return createInstanceOverrideState()
  }
  const self =
    'self' in state ? deserializeEntries(state.self) : new Map<InstanceOverrideField, unknown>()
  const keyed = (entries: unknown) => {
    const result = new Map<string, Map<InstanceOverrideField, unknown>>()
    if (!Array.isArray(entries)) return result
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') continue
      result.set(entry[0], deserializeEntries(entry[1]))
    }
    return result
  }
  const layers = keyed('layers' in state ? state.layers : undefined)
  // A state saved before copies were named by their paths keys its layers by copy ids.
  if (!('descendants' in state)) return { self, layers }
  return { self, layers, legacyCopies: keyed(state.descendants) }
}

/**
 * A new state holding the same recorded values: its maps are its own, so writing into either
 * state leaves the other as it was, while the values, which are replaced rather than written
 * into, are shared. Cheaper than a clone for an edit that records one value.
 */
export function copyInstanceOverrideState(state: InstanceOverrideState): InstanceOverrideState {
  return {
    self: new Map(state.self),
    layers: new Map([...state.layers].map(([path, fields]) => [path, new Map(fields)]))
  }
}

export function cloneInstanceOverrideState(state: InstanceOverrideState): InstanceOverrideState {
  const clone = (fields: ReadonlyMap<InstanceOverrideField, unknown>) =>
    new Map([...fields].map(([field, value]) => [field, structuredClone(value)]))
  return {
    self: clone(state.self),
    layers: new Map([...state.layers].map(([path, fields]) => [path, clone(fields)]))
  }
}

export interface InstanceOverrideReferenceMapper {
  node: (id: string) => string
  /**
   * A variable renamed to `undefined` is let go: an override binding it becomes an unbound claim,
   * as unbinding the variable in the instance records one, so the instance keeps the field.
   */
  variable: (id: string) => string | undefined
  collection?: (id: string) => string | undefined
  property?: (id: string) => string | undefined
  /**
   * Whether a component property, by its id before `property` renames it, is an instance swap,
   * whose values name components and are renamed by `node`; other values, such as text, stay.
   * Without it no property value is renamed.
   */
  swapProperty?: (id: string) => boolean
  /**
   * The component an instance swap property value names, for a transfer that leaves some
   * behind; such values are renamed by `node` without it.
   */
  swapValue?: (id: string) => string
  /** The styles recorded values link to, for a transfer that brings its own copies of them. */
  style?: (id: string) => string
  /** The variable modes recorded values set, for a transfer that renames them. */
  mode?: (id: string) => string
  /**
   * The layer a recorded text link names, for a transfer that renames the links the layers show;
   * links keep naming their layers without it.
   */
  link?: (id: string) => string
  /** The layer a recorded interaction goes to; it keeps naming its layer without it. */
  target?: (id: string) => string
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string')
}

/** A recorded id with the identity it names renamed, by what its field claims. */
function remapRecordedId(
  field: string,
  value: string,
  references: InstanceOverrideReferenceMapper
): string | null {
  const { style, mode } = references
  if (field === 'componentId') return references.node(value)
  const property = overriddenAssignmentId(field)
  if (property !== undefined)
    return value && references.swapProperty?.(property)
      ? (references.swapValue ?? references.node)(value)
      : value
  if (overriddenBindingField(field) !== null) return references.variable(value) ?? null
  if (variableModeOverrideCollection(field) !== undefined && mode) return mode(value)
  if (style && (STYLE_LINK_FIELDS as readonly string[]).includes(field)) return style(value)
  return value
}

/**
 * A recorded value with the identities it names renamed: the component a swap or an instance
 * swap property shows, bound variables, linked styles, set modes, and the layers text links
 * and interactions name. Other values, such as text, stay as they are.
 */
function remapOverrideValue(
  field: string,
  value: unknown,
  references: InstanceOverrideReferenceMapper
): unknown {
  const { style, mode, collection, link, target, variable } = references
  if (typeof value === 'string') return remapRecordedId(field, value, references)
  // A variable let go leaves its field unbound, as unbinding it in the instance does.
  if (field === 'boundVariables' && isStringRecord(value))
    return omitBy(
      mapValues(value, (id) => references.variable(id)),
      (id) => id === undefined
    )
  if (field === 'variableModes' && isStringRecord(value)) {
    const modes = mode ? mapValues(value, (id) => mode(id)) : { ...value }
    return collection ? mapKeys(modes, (_, id) => collection(id) ?? id) : modes
  }
  if (field === 'styleRuns' && Array.isArray(value))
    return remapStyleRunReferences(value as StyleRun[], {
      variable: references.variable,
      style: style ?? ((id) => id),
      node: link
    })
  if (overriddenInteractionId(field) !== undefined && value)
    return mapInteractionClaim(value as Interaction | InteractionChange, { target, variable })
  return structuredClone(value)
}

type PropertyDefinitions = Pick<SceneNode, 'componentPropertyDefinitions'>

/** The ids of the instance-swap properties among `definitions`, whose values name components. */
export function swapPropertyIds(
  definitions: PropertyDefinitions['componentPropertyDefinitions']
): string[] {
  return definitions
    .filter((definition) => definition.type === 'INSTANCE_SWAP')
    .map((definition) => definition.id)
}

/** The instance-swap properties `nodes` define, whose values name components. */
export function instanceSwapPropertyIds(nodes: Iterable<PropertyDefinitions>): Set<string> {
  return new Set([...nodes].flatMap((node) => swapPropertyIds(node.componentPropertyDefinitions)))
}

/**
 * Whether a component property is an instance swap, by the definitions `nodes` hold, for
 * `InstanceOverrideReferenceMapper.swapProperty`. The definitions are read on the first ask, so
 * a remap that meets no property value reads none.
 */
export function instanceSwapLookup(
  nodes: () => Iterable<PropertyDefinitions>
): (propertyId: string) => boolean {
  let ids: Set<string> | undefined
  return (propertyId) => {
    ids ??= instanceSwapPropertyIds(nodes())
    return ids.has(propertyId)
  }
}

const ASSIGNMENT_OVERRIDE_PREFIX = 'componentPropertyAssignments/'

export function assignmentOverrideField(propertyId: string): string {
  return `${ASSIGNMENT_OVERRIDE_PREFIX}${propertyId}`
}

export function overriddenAssignmentId(field: string): string | undefined {
  return field.startsWith(ASSIGNMENT_OVERRIDE_PREFIX)
    ? field.slice(ASSIGNMENT_OVERRIDE_PREFIX.length)
    : undefined
}

const VARIABLE_MODE_FIELD_PREFIX = 'variableModes/'

export function variableModeOverrideField(collectionId: string): InstanceOverrideField {
  return `${VARIABLE_MODE_FIELD_PREFIX}${collectionId}`
}

export function variableModeOverrideCollection(field: InstanceOverrideField): string | undefined {
  return field.startsWith(VARIABLE_MODE_FIELD_PREFIX)
    ? field.slice(VARIABLE_MODE_FIELD_PREFIX.length)
    : undefined
}

/**
 * Remap runtime identities: the component layers a path names, swapped components, bound
 * variables, properties, collections, and the styles and modes recorded values name. Ordinary
 * strings and source-format payloads stay opaque.
 */
export function remapInstanceOverrideState(
  state: InstanceOverrideState,
  references: InstanceOverrideReferenceMapper
): InstanceOverrideState {
  const remapField = (field: string): string | undefined => {
    const property = overriddenAssignmentId(field)
    if (property !== undefined && references.property) {
      const mapped = references.property(property)
      return mapped === undefined ? undefined : assignmentOverrideField(mapped)
    }
    const collection = variableModeOverrideCollection(field)
    if (collection === undefined || !references.collection) {
      return field
    }
    const mapped = references.collection(collection)
    return mapped === undefined ? undefined : variableModeOverrideField(mapped)
  }
  const fields = (entries: ReadonlyMap<string, unknown>) =>
    new Map(
      [...entries].flatMap(([field, value]) => {
        const mapped = remapField(field)
        return mapped === undefined
          ? []
          : [[mapped, remapOverrideValue(field, value, references)] as const]
      })
    )
  const layers = new Map<string, Map<string, unknown>>()
  for (const [key, entries] of state.layers) {
    const mapped = overridePathKey(parseOverridePathKey(key).map(references.node))
    if (layers.has(mapped)) throw new Error(`Duplicate remapped override path ${mapped}`)
    layers.set(mapped, fields(entries))
  }
  return { self: fields(state.self), layers }
}

function fieldsAt(
  state: InstanceOverrideState,
  path: OverridePath
): Map<InstanceOverrideField, unknown> | undefined {
  return path.length === 0 ? state.self : state.layers.get(overridePathKey(path))
}

/** All fields overridden at `path`, empty when there are none. */
export function instanceOverridesAt(
  state: InstanceOverrideState,
  path: OverridePath
): ReadonlyMap<InstanceOverrideField, unknown> {
  return fieldsAt(state, path) ?? new Map()
}

export function getInstanceOverride(
  state: InstanceOverrideState,
  path: OverridePath,
  field: InstanceOverrideField
): unknown {
  return fieldsAt(state, path)?.get(field)
}

export function hasInstanceOverride(
  state: InstanceOverrideState,
  path: OverridePath,
  field: InstanceOverrideField
): boolean {
  return fieldsAt(state, path)?.has(field) ?? false
}

export function setInstanceOverride(
  state: InstanceOverrideState,
  path: OverridePath,
  field: InstanceOverrideField,
  value: unknown
): void {
  if (path.length === 0) {
    state.self.set(field, value)
    return
  }
  const key = overridePathKey(path)
  const fields = state.layers.get(key) ?? new Map<string, unknown>()
  fields.set(field, value)
  state.layers.set(key, fields)
}

export function deleteInstanceOverride(
  state: InstanceOverrideState,
  path: OverridePath,
  field: InstanceOverrideField
): boolean {
  const fields = fieldsAt(state, path)
  if (!fields?.delete(field)) return false
  if (path.length > 0 && fields.size === 0) state.layers.delete(overridePathKey(path))
  return true
}

export function clearInstanceOverrides(state: InstanceOverrideState): void {
  state.self.clear()
  state.layers.clear()
}

export function forEachInstanceOverride(
  state: InstanceOverrideState,
  callback: (path: OverridePath, field: InstanceOverrideField, value: unknown) => void
): void {
  for (const [field, value] of state.self) callback([], field, value)
  for (const [key, fields] of state.layers) {
    const path = parseOverridePathKey(key)
    for (const [field, value] of fields) callback(path, field, value)
  }
}
