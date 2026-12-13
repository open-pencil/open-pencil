import { compact, partition, uniq } from 'es-toolkit/array'
import { omit, omitBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import { BLACK } from '../constants'
import type { SceneGraph } from '../graph'
import { findInstanceAncestor, forgetInstanceOverride, recordInstanceOverride } from '../instances'
import { INSTANCE_OVERRIDE_FIELDS } from '../instances/fields'
import { bindingOverrideField, setInstanceOverride } from '../instances/overrides'
import { layoutSizingFields, layoutSizingUpdates, textAutoResizeFor } from '../layout/sizing'
import { siblingOrderKeys } from '../order-keys'
import {
  independentStrokeWeightChanges,
  isStrokeSideWeightField,
  STROKE_WEIGHT_SIDES,
  uniformStrokeWeightChanges
} from '../strokes'
import {
  TEXT_BINDABLE_FIELDS,
  type Effect,
  type SceneNode,
  type TextBindableField,
  type Variable,
  type VariableCollection,
  type VariableCollectionMode,
  type VariableType,
  type VariableValue
} from '../types'
import {
  isNumericVariableBindingField,
  variableBindingOwner,
  assignVariableBindingUnits
} from './bindings'
import { CORNER_RADIUS_SIDES, independentCornerChanges, isCornerRadiusField } from './corners'
import {
  BOOLEAN_BINDING_FIELDS,
  effectBindableProperties,
  effectBindingTarget,
  effectBindingVariableType,
  type EffectBindingProperty,
  paintBindingTarget,
  STRING_BINDING_FIELDS,
  TEXT_CONTENT_VARIABLE_TYPES,
  VISIBILITY_VARIABLE_TYPES
} from './fields'
import { applyBoundPaintColor } from './paints'
import { claimedSideFields } from './sides'
import { isSizeField, SIZE_AXIS, type SizeField } from './size'

export * from './resolution'

/**
 * Variables a list shows: every one but those deleted, on their own or with their collection,
 * which only their bindings still reach.
 */
export function liveVariables(graph: SceneGraph): Variable[] {
  return [...graph.variables.values()].filter(
    (variable) =>
      !variable.deleted && !graph.variableCollections.get(variable.collectionId)?.deleted
  )
}

/** Collections a list shows: every one but those deleted. */
export function liveCollections(graph: SceneGraph): VariableCollection[] {
  return [...graph.variableCollections.values()].filter((collection) => !collection.deleted)
}

/**
 * A collection's deleted variables, which its `variableIds` leave out. A deleted collection's
 * variables are all deleted.
 */
export function deletedVariablesOf(graph: SceneGraph, collectionId: string): Variable[] {
  return [...graph.variables.values()].filter(
    (variable) => variable.collectionId === collectionId && variable.deleted
  )
}

export function everyVariableIdOf(graph: SceneGraph, collectionId: string): string[] {
  return [
    ...(graph.variableCollections.get(collectionId)?.variableIds ?? []),
    ...deletedVariablesOf(graph, collectionId).map((variable) => variable.id)
  ]
}

export function addVariable(graph: SceneGraph, variable: Variable): void {
  graph.willChangeVariable(variable.id)
  graph.variables.set(variable.id, variable)
  const collection = graph.variableCollections.get(variable.collectionId)
  if (!collection) return
  // A collection lists its live variables, so one replaced by its deleted record leaves the list.
  if (collection.variableIds.includes(variable.id) === !variable.deleted) return
  graph.willChangeCollection(collection.id)
  collection.variableIds = variable.deleted
    ? collection.variableIds.filter((id) => id !== variable.id)
    : [...collection.variableIds, variable.id]
}

export function removeVariable(graph: SceneGraph, id: string): void {
  const variable = graph.variables.get(id)
  if (!variable) return
  graph.willChangeVariable(id)
  graph.variables.delete(id)
  const collection = graph.variableCollections.get(variable.collectionId)
  if (collection) {
    graph.willChangeCollection(collection.id)
    collection.variableIds = collection.variableIds.filter((vid) => vid !== id)
  }
  for (const node of graph.nodes.values()) {
    const hadBinding = Object.values(node.boundVariables).includes(id)
    if (!hadBinding) continue
    graph.willChangeNode(node)
    node.boundVariables = omitBy(node.boundVariables, (varId) => varId === id) as Record<
      string,
      string
    >
    node.variableBindingScales = omitBy(
      node.variableBindingScales,
      (_, field) => !(field in node.boundVariables)
    )
    graph.emitter.emit('node:updated', node.id, {
      boundVariables: { ...node.boundVariables },
      variableBindingScales: { ...node.variableBindingScales }
    })
    markBoundVariablesOverrideOnInstance(graph, node.id)
  }
}

export function deleteVariable(graph: SceneGraph, id: string): void {
  const variable = graph.variables.get(id)
  if (!variable || variable.deleted) {
    return
  }
  addVariable(graph, { ...variable, deleted: true })
}

export function deleteCollection(graph: SceneGraph, id: string): void {
  const collection = graph.variableCollections.get(id)
  if (!collection || collection.deleted) {
    return
  }
  for (const variableId of collection.variableIds) {
    deleteVariable(graph, variableId)
  }
  addCollection(graph, { ...collection, deleted: true })
}

export function addCollection(graph: SceneGraph, collection: VariableCollection): void {
  graph.willChangeCollection(collection.id)
  graph.variableCollections.set(collection.id, collection)
}

/** The value a new variable of this type starts with, unless it is given one. */
export function defaultVariableValue(type: VariableType, value?: VariableValue): VariableValue {
  if (value !== undefined) return value
  if (type === 'COLOR') return { ...BLACK }
  if (type === 'FLOAT' || type === 'TIMING') return 0
  if (type === 'BOOLEAN') return false
  // Figma starts an easing as IN_CUBIC with no numbers, which it shows as Ease in.
  if (type === 'EASING') return { easing: 'IN_CUBIC' }
  return ''
}

export function createVariable(
  graph: SceneGraph,
  generateId: () => string,
  name: string,
  type: VariableType,
  collectionId: string,
  value?: VariableValue
): Variable {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) throw new Error(`Collection "${collectionId}" not found`)
  const id = generateId()
  const defaultValue = defaultVariableValue(type, value)
  const valuesByMode: Record<string, VariableValue> = {}
  for (const mode of collection.modes) {
    valuesByMode[mode.modeId] = structuredClone(defaultValue)
  }
  const variable: Variable = {
    id,
    name,
    type,
    collectionId,
    valuesByMode,
    description: '',
    hiddenFromPublishing: false
  }
  addVariable(graph, variable)
  return variable
}

export function createCollection(
  graph: SceneGraph,
  generateId: () => string,
  name: string
): VariableCollection {
  const id = generateId()
  const modeId = generateId()
  const collection: VariableCollection = {
    id,
    name,
    modes: [{ modeId, name: 'Mode 1' }],
    defaultModeId: modeId,
    variableIds: []
  }
  addCollection(graph, collection)
  return collection
}

export function removeCollection(graph: SceneGraph, id: string): void {
  const collection = graph.variableCollections.get(id)
  if (collection) {
    for (const varId of Array.from(collection.variableIds)) {
      removeVariable(graph, varId)
    }
    for (const variable of deletedVariablesOf(graph, id)) removeVariable(graph, variable.id)
  }
  graph.willChangeCollection(id)
  graph.variableCollections.delete(id)
}

export function addMode(
  graph: SceneGraph,
  collectionId: string,
  modeId: string,
  name: string,
  sourceMode?: string
): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) return
  graph.willChangeCollection(collectionId)
  collection.modes.push({ modeId, name })
  const sourceModeId = sourceMode ?? collection.defaultModeId
  for (const varId of everyVariableIdOf(graph, collectionId)) {
    const variable = graph.variables.get(varId)
    if (!variable) continue
    graph.willChangeVariable(varId)
    variable.valuesByMode[modeId] = structuredClone(
      variable.valuesByMode[sourceModeId] ?? Object.values(variable.valuesByMode)[0]
    )
  }
}

/** Add a mode with a new ID from `generateId`; undo and redo replay it with `addMode`. */
export function createMode(
  graph: SceneGraph,
  generateId: () => string,
  collectionId: string,
  name: string,
  sourceMode?: string
): string | undefined {
  if (!graph.variableCollections.has(collectionId)) return undefined
  const modeId = generateId()
  addMode(graph, collectionId, modeId, name, sourceMode)
  return modeId
}

export function removeMode(graph: SceneGraph, collectionId: string, modeId: string): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection || collection.modes.length <= 1) return
  graph.willChangeCollection(collectionId)
  collection.modes = collection.modes.filter((m) => m.modeId !== modeId)
  if (collection.defaultModeId === modeId) {
    collection.defaultModeId = collection.modes[0].modeId
  }
  for (const varId of everyVariableIdOf(graph, collectionId)) {
    const variable = graph.variables.get(varId)
    if (!variable) continue
    graph.willChangeVariable(varId)
    variable.valuesByMode = omit(variable.valuesByMode, [modeId])
  }
}

export function renameMode(
  graph: SceneGraph,
  collectionId: string,
  modeId: string,
  name: string
): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) return
  const mode = collection.modes.find((m) => m.modeId === modeId)
  if (!mode) return
  graph.willChangeCollection(collectionId)
  mode.name = name
}

export function setDefaultMode(graph: SceneGraph, collectionId: string, modeId: string): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) return
  if (!collection.modes.some((m) => m.modeId === modeId)) return
  graph.willChangeCollection(collectionId)
  collection.defaultModeId = modeId
  collection.modes = withSortPositionsInOrder(modesDefaultFirst(collection))
}

function withSortPositionsInOrder(modes: VariableCollectionMode[]): VariableCollectionMode[] {
  if (modes.every((mode) => !mode.sortPosition)) {
    return modes
  }
  const positions = siblingOrderKeys(modes.map((mode) => mode.sortPosition))
  return modes.map((mode, index) => ({ ...mode, sortPosition: positions[index] }))
}

/** Figma has no default-mode field: the first mode is the default. */
export function modesDefaultFirst(collection: VariableCollection): VariableCollectionMode[] {
  const [defaults, rest] = partition(collection.modes, (m) => m.modeId === collection.defaultModeId)
  return [...defaults, ...rest]
}

export function getVariablesForCollection(graph: SceneGraph, collectionId: string): Variable[] {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) return []
  return collection.variableIds
    .map((id) => graph.variables.get(id))
    .filter((v): v is Variable => v !== undefined)
}

export function getVariablesByType(graph: SceneGraph, type: VariableType): Variable[] {
  return liveVariables(graph).filter((v) => v.type === type)
}

/** Checks that an effect binding names an effect the node has, a property it binds, and its type. */
function assertEffectBinding(
  effects: readonly Effect[],
  target: { index: number; property: EffectBindingProperty },
  type: VariableType,
  field: string
): void {
  const effect = effects.at(target.index)
  if (!effect) {
    throw new Error(`Index ${target.index} out of range for effects (length ${effects.length})`)
  }
  if (!effectBindableProperties(effect.type).includes(target.property)) {
    throw new Error(`A ${effect.type} effect has no bindable ${target.property} ("${field}")`)
  }
  if (type !== effectBindingVariableType(target.property)) {
    throw new Error(`Cannot bind ${type} variable to effect field "${field}"`)
  }
}

/** Checks a paint binding and drops the list's dead top-level binding it replaces. */
function preparePaintBinding(
  graph: SceneGraph,
  node: SceneNode,
  paint: { list: 'fills' | 'strokes'; index: number },
  variable: Variable,
  field: string
): void {
  // Color fields require COLOR variable type
  if (variable.type !== 'COLOR') {
    throw new Error(`Cannot bind ${variable.type} variable to color field "${field}"`)
  }
  // Validate index is within current array bounds
  const currentLength = node[paint.list].length
  if (paint.index >= currentLength) {
    throw new Error(`Index ${paint.index} out of range for ${paint.list} (length ${currentLength})`)
  }
  // Auto-remove top-level dead binding (e.g. 'fills') when setting indexed binding
  if (paint.list in node.boundVariables) {
    graph.willChangeNode(node)
    node.boundVariables = omit(node.boundVariables, [paint.list])
  }
}

const TEXT_BINDABLE: ReadonlySet<string> = new Set(TEXT_BINDABLE_FIELDS)

function isTextBindableField(field: string): field is TextBindableField {
  return TEXT_BINDABLE.has(field)
}

/**
 * Checks the variable's type against a scalar, text, boolean, or text style field, and says
 * whether the field is one of those. A text style binds every field a range of characters can,
 * its face by style or by weight.
 */
function assertFieldVariableType(node: SceneNode, field: string, variable: Variable): boolean {
  if (isNumericVariableBindingField(field)) {
    if (variable.type !== 'FLOAT')
      throw new Error(`Cannot bind ${variable.type} variable to scalar field "${field}"`)
    return true
  }
  if (STRING_BINDING_FIELDS.has(field)) {
    const types: readonly VariableType[] =
      field === 'text' ? TEXT_CONTENT_VARIABLE_TYPES : ['STRING']
    if (!types.includes(variable.type))
      throw new Error(`Cannot bind ${variable.type} variable to string field "${field}"`)
    return true
  }
  if (BOOLEAN_BINDING_FIELDS.has(field)) {
    if (!VISIBILITY_VARIABLE_TYPES.some((type) => type === variable.type))
      throw new Error(`Cannot bind ${variable.type} variable to boolean field "${field}"`)
    return true
  }
  if (node.sharedStyleType !== 'TEXT' || !isTextBindableField(field)) return false
  const type: VariableType = field === 'fontStyle' ? 'STRING' : 'FLOAT'
  if (variable.type !== type)
    throw new Error(`Cannot bind ${variable.type} variable to text style field "${field}"`)
  return true
}

export function bindVariable(
  graph: SceneGraph,
  nodeId: string,
  field: string,
  variableId: string
): void {
  const node = graph.nodes.get(nodeId)
  if (!node) return

  // Validate variable exists
  const variable = graph.variables.get(variableId)
  if (!variable) {
    throw new Error(`Variable "${variableId}" not found`)
  }

  const paint = paintBindingTarget(field)
  if (paint) preparePaintBinding(graph, node, paint, variable, field)

  const effect = effectBindingTarget(field)
  if (effect) assertEffectBinding(node.effects, effect, variable.type, field)

  const isKnownField =
    assertFieldVariableType(node, field, variable) || paint !== null || effect !== null

  if (!isKnownField) {
    throw new Error(`Unknown binding field "${field}"`)
  }

  graph.willChangeNode(node)
  node.boundVariables = { ...node.boundVariables, [field]: variableId }
  assignVariableBindingUnits(graph, node, field)
  markBoundVariablesOverrideOnInstance(graph, nodeId, field)
  graph.emitter.emit('node:updated', nodeId, {
    boundVariables: { ...node.boundVariables },
    variableBindingScales: { ...node.variableBindingScales }
  })
  // A paint takes its variable's color, alpha as opacity, when it binds, as Figma's does.
  if (paint) applyBoundPaintColor(graph, node, field)
}

/**
 * What Figma changes on a layer when a person or script binds one of its fields, kept after
 * unbinding: a bound width or height becomes fixed, a bound corner draws the corners apart, a bound
 * stroke side draws the sides apart, and a bound stroke weight gives every side that weight.
 * A bound size also replaces a size the layer's instance kept. Bindings a document already holds
 * keep their hug, fill and drawing.
 */
export function adjustLayerForNewBinding(graph: SceneGraph, nodeId: string, field: string): void {
  const node = graph.nodes.get(nodeId)
  if (!node) {
    return
  }
  // The binding sets the size from now on, not a size the layer's instance kept.
  if (isSizeField(field)) forgetInstanceOverride(graph, node.id, field)
  const changes = layerChangesForBinding(graph, node, field)
  const claimed = claimedFieldsFor(graph, node, changes, field)
  if (!isEmptyObject(changes)) graph.updateNode(node.id, changes)
  // A bound size claims its fixed sizing even when it was fixed already, so an instance keeps it
  // if its component starts to hug or fill.
  const sizing = isSizeField(field) ? layoutSizingFields(graph, node, SIZE_AXIS[field]) : []
  recordInstanceOverride(graph, node.id, uniq([...claimed, ...sizing]))
}

function layerChangesForBinding(
  graph: SceneGraph,
  node: SceneNode,
  field: string
): Partial<SceneNode> {
  if (isSizeField(field)) {
    return {
      ...omit(layoutSizingUpdates(graph, node, SIZE_AXIS[field], 'FIXED'), ['textAutoResize']),
      ...textSizingFixedBy(node, field)
    }
  }
  if (isCornerRadiusField(field)) return independentCornerChanges(node)
  if (isStrokeSideWeightField(field)) return independentStrokeWeightChanges(node)
  if (field === 'strokeWeight') return uniformStrokeWeightChanges(node)
  return {}
}

/** What a binding's changes claim in an instance: a side bound, and the other sides it moved. */
function claimedFieldsFor(
  graph: SceneGraph,
  node: SceneNode,
  changes: Partial<SceneNode>,
  field: string
): string[] {
  if (isCornerRadiusField(field))
    return claimedSideFields(graph, node, changes, CORNER_RADIUS_SIDES, field)
  if (isStrokeSideWeightField(field))
    return claimedSideFields(graph, node, changes, STROKE_WEIGHT_SIDES, field)
  return Object.keys(changes)
}

function textSizingFixedBy(
  node: SceneNode,
  field: SizeField
): Pick<Partial<SceneNode>, 'textAutoResize'> {
  if (node.type !== 'TEXT') {
    return {}
  }
  const autoResize = textAutoResizeFor(
    field === 'height' && node.textAutoResize === 'WIDTH_AND_HEIGHT',
    field === 'width' && node.textAutoResize !== 'NONE'
  )
  return autoResize === node.textAutoResize ? {} : { textAutoResize: autoResize }
}

export function unbindVariable(graph: SceneGraph, nodeId: string, field: string): void {
  const node = graph.nodes.get(nodeId)
  if (!node) return
  if (!(field in node.boundVariables)) return
  graph.willChangeNode(node)
  node.boundVariables = omit(node.boundVariables, [field])
  node.variableBindingScales = omit(node.variableBindingScales, [field])
  markBoundVariablesOverrideOnInstance(graph, nodeId, field, { keepValue: true })
  graph.emitter.emit('node:updated', nodeId, {
    boundVariables: { ...node.boundVariables },
    variableBindingScales: { ...node.variableBindingScales }
  })
}

function isInstanceOverrideField(field: string): boolean {
  return (INSTANCE_OVERRIDE_FIELDS as readonly string[]).includes(field)
}

function markBoundVariablesOverrideOnInstance(
  graph: SceneGraph,
  nodeId: string,
  field?: string,
  { keepValue = false } = {}
): void {
  const node = graph.nodes.get(nodeId)
  if (!node) return

  const owner = variableBindingOwner(graph, node)
  if (owner.type !== 'INSTANCE') return
  const nearest = findInstanceAncestor(graph, nodeId)
  const instances = uniq(compact([nearest, owner])).filter((x) => x.id !== nodeId)
  for (const instance of instances) graph.willChangeNode(instance)
  if (nearest) setInstanceOverride(nearest.instanceOverrides, nearest.id, nodeId, 'boundVariables')
  setInstanceOverride(owner.instanceOverrides, owner.id, nodeId, 'boundVariables')
  // Each instance claims the binding it changed alone, so the layer's other bindings keep
  // following their components, as Figma claims only the paint or effect a script edits.
  if (field)
    for (const instance of uniq(compact([nearest, owner])))
      setInstanceOverride(
        instance.instanceOverrides,
        instance.id,
        nodeId,
        bindingOverrideField(field),
        node.boundVariables[field] ?? null
      )
  // An unbound layer keeps the value it showed, which a component change then leaves alone, as
  // Figma claims the field with the binding (live: unbinding an instance layer's opacity).
  if (field && keepValue && isInstanceOverrideField(field))
    for (const instance of uniq(compact([nearest, owner])))
      setInstanceOverride(instance.instanceOverrides, instance.id, nodeId, field)
  for (const instance of instances)
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
}

export * from './bindings'
export * from './style-bindings'
export * from './corners'
export * from './sides'
export * from './easing'
export * from './formula'
export * from './formula/schema'
export * from './lookup'
export * from './motion'
export * from './paints'
export * from './schema'
export * from './text'
export * from './token'
export * from './value'
