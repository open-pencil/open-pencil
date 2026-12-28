import { uniq } from 'es-toolkit/array'
import { omitBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import type { NodeCloneMode } from '../copy'
import type { SceneGraph } from '../graph'
import { fitPlacedBooleans } from '../group-bounds'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  sharedResizeSnapshot
} from '../resize'
import {
  detachOwnedSlotContent,
  restoreOwnedSlotContent,
  type ParkedSlotContent
} from '../slots/frames'
import { changesMoreThanStrokeLines } from '../strokes'
import type { SceneNode } from '../types'
import { applyBoundPaintColorsIn, keepCopyBoundPaints } from '../variables/paints'
import {
  instanceLayerLineage,
  instanceLayerSource,
  isSwappedCopy,
  overrideTarget,
  overriddenFields
} from './addressing'
import { adoptCopies, isAdoptedField, lineageOverrides } from './adopt'
import { copyScopeOf, createCopies, syncsFromComponent } from './build'
import { keepOwnContentSize } from './content-size'
import { sourceInTargetCoordinates } from './coordinates'
import { groupCopyRemovals, type CopyRemovals } from './copies'
import { canCreateInstance } from './cycles'
import { INSTANCE_ROOT_SYNC_PROPS, isOverridableField } from './fields'
import { interactionOverrideChanges, ownInteractions } from './interactions'
import { parseInstanceLayerId } from './layer-ids'
import { instanceMainComponent } from './main-component'
import {
  cloneInstanceOverrideState,
  copyInstanceOverrideState,
  bindingOverrideField,
  createInstanceOverrideState,
  deleteInstanceOverride,
  getInstanceOverride as getOverrideAt,
  hasInstanceOverride as hasOverrideAt,
  overriddenBindingField,
  setInstanceOverride,
  type InstanceOverrideState
} from './overrides'
import { layerOverrideValue } from './overrides/values'
import { bindingProtection, isProtectedSyncField, syncBindingFields } from './protection'
import { keepOwnShareSizes } from './shares'
import { followComponentLayers } from './swap'
import { syncCopyFromSource, syncInstanceChildren } from './sync'
import {
  applySyncedStrokeLines,
  copyProp,
  updateSyncedProps,
  withSyncedStyleBindings
} from './synced-fields'

export { canCreateInstance, createsComponentCycle, cycleSafeParent } from './cycles'
export { keepUsedMainComponents, unusedKeptComponents, usedMainComponents } from './deleted'
export { hasInstanceOverride } from './enclosing-overrides'
export { findInstanceAncestor, instanceMainComponent } from './main-component'
export { copySources, findCopy, resolveCopyPath } from './lookup'
export {
  deleteLayerOverride,
  getLayerOverride,
  hasLayerOverride,
  instanceLayerLineage,
  instanceLayerSource,
  isSwappedAt,
  isSwappedCopy,
  overrideTarget,
  overriddenFields,
  setLayerOverride,
  sourceLayerId,
  type OverrideTarget
} from './addressing'
export { adoptCopies, lineageOverrides, ownOverrides } from './adopt'
export { propertyDrivenFields } from './assignments'
export { copyLayerTrees } from './copy-trees'
export { renameKeptOverrides } from './kept-overrides'
export { renameRemovedCopies } from './copies'
export { completeGeneratedCopy } from './generated-copies'
export { clonedLayerIds, clonedLayerOverrides } from './clone-tree'
export {
  copyLayerId,
  instanceLayerId,
  instanceScope,
  isInstanceLayerId,
  layerSegments,
  overridePathKey,
  ownLayerId,
  parseInstanceLayerId,
  parseOverridePathKey,
  pathStartsWith,
  type InstanceLayerAddress,
  type InstanceScope
} from './layer-ids'
export {
  adoptedMissingComponent,
  MISSING_COMPONENT_FIELDS,
  savedMissingComponentId,
  shownMissingComponentId
} from './missing-component'
export { isLegacyInstanceLayer, migrateInstanceLayers } from './migrate'
export { applySyncedStrokeLines } from './synced-fields'
export {
  appliedOverrideValue,
  layerOverrideValue,
  overrideValueChanges,
  takeOverrideValuesFromLayers
} from './overrides/values'
export { walkInstanceSources } from './source-walk'
export {
  appliesRecordedValue,
  INSTANCE_FIELDS,
  INSTANCE_FOLLOWED_FIELDS,
  INSTANCE_OVERRIDE_FIELDS,
  INSTANCE_SYNC_FIELDS,
  INSTANCE_SYNC_PROPS,
  instanceFieldOwner,
  instanceFieldSpec,
  isOverridableField,
  overrideClaim,
  type InstanceField,
  type InstanceFieldSpec,
  type OverridableField,
  type OverrideClaim
} from './fields'

export function copyInstanceComponentProps(component: SceneNode): Partial<SceneNode> {
  const props: Partial<SceneNode> = {}
  for (const key of INSTANCE_ROOT_SYNC_PROPS) copyProp(props, component, key)
  return props
}

export function createInstance(
  graph: SceneGraph,
  componentId: string,
  parentId: string,
  overrides: Partial<SceneNode> = {}
): SceneNode | null {
  const component = graph.nodes.get(componentId)
  if (component?.type !== 'COMPONENT' || !canCreateInstance(graph, componentId, parentId))
    return null

  const props: Partial<SceneNode> = {
    ...copyInstanceComponentProps(component),
    name: component.name
  }

  // The component checked above is the one the instance shows, whatever `overrides` holds.
  const instance = graph.createNode('INSTANCE', parentId, { ...props, ...overrides, componentId })

  const scope = copyScopeOf(graph, instance)
  if (scope) createCopies(graph, scope, component, instance)
  // The copies arrive at the component's size; an instance created at another one places them by
  // their constraints, as resizing it afterwards does.
  placeCopiedChildrenForSize(graph, component, instance)
  // A copy shows its bound paints in its own context, not as its component's paints hold them.
  applyBoundPaintColorsIn(graph, instance.id)

  return instance
}

/**
 * Places a new instance's copies as its own size asks, from the size the component gave them.
 * Cloning writes them at the component's size, in the instance's coordinates, so an instance
 * created straight at another size would otherwise keep every layer at the component's size and
 * place, while resizing it to the same size scales them; Figma scales a copy's `scale` layers
 * however it reaches that size.
 */
function placeCopiedChildrenForSize(
  graph: SceneGraph,
  component: SceneNode,
  instance: SceneNode
): void {
  if (instance.childIds.length === 0) return
  // The component's size in the copies' coordinates, which a scaled instance holds apart.
  const from = sourceInTargetCoordinates(component, instance.componentScale)
  if (from.width === instance.width && from.height === instance.height) return
  // The copies are new and every pass writes new geometry, so the snapshots need no copies of it.
  const originals = collectResizeDescendants(graph, instance.id, sharedResizeSnapshot)
  if (!originals) return
  // An auto layout frame places its own constrained layers for the size it has, which a pass
  // only gives it as it writes; each pass starts from the snapshots, so the placement repeats
  // until no such frame changes size, one level deeper each time.
  for (let pass = 0; pass <= originals.size; pass++) {
    const changes = computeConstrainedResizeChanges(graph, instance.id, from, instance, originals)
    const resizesLayout = [...changes].some(([id, change]) => resizesLayoutFrame(graph, id, change))
    for (const [id, change] of changes) writeChanged(graph, id, change)
    if (!resizesLayout) break
  }
  // The booleans placed take their results' boxes, as a resize of the instance gives them.
  fitPlacedBooleans(graph, originals)
}

/** Writes only what differs: the plan places every layer, most of them where they already are. */
function writeChanged(graph: SceneGraph, id: string, change: Partial<SceneNode>): void {
  const node = graph.nodes.get(id)
  if (!node) return
  const changed = omitBy(change, (value, key) => node[key] === value)
  if (!isEmptyObject(changed)) graph.updateNode(id, changed)
}

function resizesLayoutFrame(graph: SceneGraph, id: string, change: Partial<SceneNode>): boolean {
  const node = graph.nodes.get(id)
  if (!node || node.layoutMode === 'NONE') return false
  const { width = node.width, height = node.height } = change
  return width !== node.width || height !== node.height
}

export function populateInstanceChildren(
  graph: SceneGraph,
  instanceId: string,
  componentId: string,
  mode: NodeCloneMode = 'deep'
): void {
  const instance = graph.nodes.get(instanceId)
  const component = graph.nodes.get(componentId)
  if (!instance || !component || instance.type !== 'INSTANCE') return
  const scope = copyScopeOf(graph, instance)
  if (scope) createCopies(graph, scope, component, instance, mode)
}

/** A copy of a nested instance is swapped by its owner, which records the component it shows. */
function recordNestedSwap(graph: SceneGraph, instance: SceneNode, componentId: string): void {
  const target = overrideTarget(graph, instance)
  if (!target || target.path.length === 0) return
  // A new state rather than an edit of the old one, so a preview that captured the old state
  // puts it back on cancel.
  const overrides = cloneInstanceOverrideState(target.owner.instanceOverrides)
  setInstanceOverride(overrides, target.path, 'componentId', componentId)
  graph.updateNode(target.owner.id, { instanceOverrides: overrides })
}

/**
 * A copy nested in an outer instance shows what the component it sits in set on its layers, such
 * as a tab's label, through the layers it copies: overrides the component's nested instance
 * holds, or an instance inside it, such as a caption's. Records those fields, bindings included,
 * as overrides its owner holds for its layers before a swap relinks it to another component. The
 * swap keeps what the owner records, even a value equal to the layer it copies, so they stay, as
 * Figma keeps a template's overrides across a nested swap.
 */
function adoptTemplateOverrides(graph: SceneGraph, copy: SceneNode): void {
  const target = overrideTarget(graph, copy)
  if (!target || target.path.length === 0) return
  const { owner } = target
  let overrides: InstanceOverrideState | undefined
  // The copy itself too: what its template overrides on itself stays through the swap.
  for (const node of [copy, ...graph.flattenTree(copy.id).map((entry) => entry.node)]) {
    const address = parseInstanceLayerId(node.id)
    if (address?.owner !== owner.id) continue
    for (const [field, value] of lineageOverrides(graph, node)) {
      const current = overrides ?? owner.instanceOverrides
      if (!isAdoptedField(field) || hasOverrideAt(current, address.path, field)) continue
      // A new state rather than an edit of the old one, so a preview that captured the old
      // state puts it back on cancel.
      overrides ??= cloneInstanceOverrideState(owner.instanceOverrides)
      setInstanceOverride(overrides, address.path, field, value)
    }
  }
  if (overrides) graph.updateNode(owner.id, { instanceOverrides: overrides })
}

export interface SwapInstanceOptions {
  /**
   * Keep the instance's name even when it is its old component's. A swap otherwise renames such
   * an instance after the new component, as Figma does; a view that only shows another variant,
   * such as preview, keeps names so layer paths stay the same.
   */
  keepName?: boolean
}

function namedAfter(
  graph: SceneGraph,
  instance: SceneNode,
  component: SceneNode
): SceneNode | undefined {
  const main = instanceMainComponent(graph, instance)
  const set = main?.parentId ? graph.nodes.get(main.parentId) : undefined
  if (set?.type === 'COMPONENT_SET' && component.parentId === set.id) {
    return main
  }
  // A copy is named after the layer it copies too, as that layer is after its component.
  const named = [
    instanceLayerSource(graph, instance),
    instance.componentId ? graph.nodes.get(instance.componentId) : undefined
  ]
  return named.find((node) => node?.name === instance.name) ?? named[1]
}

export function swapInstanceComponent(
  graph: SceneGraph,
  instanceId: string,
  componentId: string,
  { keepName = false }: SwapInstanceOptions = {}
): void {
  const instance = graph.nodes.get(instanceId)
  const component = graph.nodes.get(componentId)
  if (!instance || component?.type !== 'COMPONENT' || instance.type !== 'INSTANCE') return
  if (instance.parentId && !canCreateInstance(graph, componentId, instance.parentId)) return

  const previousComponent = namedAfter(graph, instance, component)
  adoptTemplateOverrides(graph, instance)
  recordNestedSwap(graph, instance, componentId)
  const source = sourceInTargetCoordinates(component, instance.componentScale, instance)
  const own = ownSyncedProps(graph, instance, component, source)
  const updates: Partial<SceneNode> = { componentId, ...own.updates }

  if (!keepName && (!previousComponent || instance.name === previousComponent.name))
    updates.name = component.name

  keepCopyBoundPaints(graph, instance, updates)
  applySyncedStrokeLines(instance, updates, own.kept)
  const slotContent = detachOwnedSlotContent(graph, instance)
  graph.updateNode(instanceId, updates)
  followComponentLayers(graph, instance, component, parkedContent(slotContent))
  restoreOwnedSlotContent(graph, instance, slotContent)
}

const NOTHING_PARKED: ReadonlySet<string> = new Set()

function parkedContent(parked: ParkedSlotContent): ReadonlySet<string> {
  if (parked.slots.length === 0) {
    return NOTHING_PARKED
  }
  return new Set(parked.slots.flatMap((slot) => slot.content))
}

/**
 * The fields a copy its owner swapped keeps from the layer it replaced, such as the size the
 * component it sits in gave that layer. Figma keeps a template's overrides across a nested swap
 * and does not write them again for the swap, so a swap read from a file records none of them,
 * where a swap made here records them when it happens.
 */
function swappedTemplateFields(graph: SceneGraph, instance: SceneNode): ReadonlySet<string> {
  if (!isSwappedCopy(graph, instance)) return NO_FIELDS
  return new Set([...lineageOverrides(graph, instance).keys()].filter(isAdoptedField))
}

const NO_FIELDS: ReadonlySet<string> = new Set()

/** What an instance takes from its component, and which fields it keeps as its own. */
function ownSyncedProps(
  graph: SceneGraph,
  instance: SceneNode,
  component: SceneNode,
  source: SceneNode
): { updates: Partial<SceneNode>; kept: (field: string) => boolean } {
  const protectedField = bindingProtection([
    overriddenFields(graph, instance),
    swappedTemplateFields(graph, instance)
  ])
  const updates: Partial<SceneNode> = {}
  syncBindingFields(instance, source, updates, protectedField)
  const kept = (key: string) => isProtectedSyncField(instance, key, protectedField)
  for (const key of INSTANCE_ROOT_SYNC_PROPS) {
    if (key !== 'boundVariables' && !kept(key)) {
      copyProp(updates, source, key)
    }
  }
  updates.interactions = ownInteractions(graph, instance, component)
  keepOwnShareSizes(graph, updates, instance)
  return { updates, kept }
}

const syncingComponentsByGraph = new WeakMap<SceneGraph, Set<string>>()

export function syncInstances(graph: SceneGraph, componentId: string): void {
  syncInstancesOf(graph, componentId, getInstances(graph, componentId))
}

/**
 * Syncs each component's instances, in order, as one edit: the copies they remove stay
 * restorable together for as long as undo keeps that edit.
 */
export function syncInstancesTogether(graph: SceneGraph, componentIds: Iterable<string>): void {
  groupCopyRemovals(graph, () => {
    for (const id of componentIds) syncInstances(graph, id)
  })
}

/**
 * Syncs one instance from its component, as `syncInstances` does for every instance. A copy of a
 * nested instance takes its component's changes through the layers it copies, so the instances
 * of the same component among those sync with it first.
 */
export function syncInstance(graph: SceneGraph, instanceId: string): void {
  const instance = graph.nodes.get(instanceId)
  const componentId = instance?.type === 'INSTANCE' ? instance.componentId : null
  if (!instance || !componentId) return
  const sources = instanceLayerLineage(graph, instance).filter(
    (source) => source.type === 'INSTANCE' && source.componentId === componentId
  )
  syncInstancesOf(graph, componentId, [instance, ...sources])
}

/** Brings an instance that takes its contents from `component` up to date with it. */
function syncFromComponent(
  graph: SceneGraph,
  component: SceneNode,
  instance: SceneNode,
  removals: CopyRemovals
): void {
  const source = sourceInTargetCoordinates(component, instance.componentScale, instance)
  const { updates, kept } = ownSyncedProps(graph, instance, component, source)
  // An instance that hugs its layers sizes to what it shows, not to the component.
  keepOwnContentSize(graph, updates, instance, source)
  updateSyncedProps(graph, instance, updates, kept)
  const scope = copyScopeOf(graph, instance)
  if (scope) syncInstanceChildren(graph, scope, component, instance, removals)
}

function syncInstancesOf(
  graph: SceneGraph,
  componentId: string,
  instances: Iterable<SceneNode>
): void {
  const component = graph.nodes.get(componentId)
  if (component?.type !== 'COMPONENT') return
  let syncing = syncingComponentsByGraph.get(graph)
  if (!syncing) {
    syncing = new Set()
    syncingComponentsByGraph.set(graph, syncing)
  }
  if (syncing.has(componentId)) return
  syncing.add(componentId)
  try {
    withSyncedStyleBindings(graph, () => {
      groupCopyRemovals(graph, (removals) => {
        // A copy of a nested instance takes the component's changes through the layer it copies,
        // so it syncs from that layer once the instances that take them directly have, shorter
        // paths first.
        const copies: SceneNode[] = []
        for (const instance of instances) {
          if (syncsFromComponent(graph, instance))
            syncFromComponent(graph, component, instance, removals)
          else copies.push(instance)
        }
        const depth = (node: SceneNode) => parseInstanceLayerId(node.id)?.path.length ?? 0
        for (const copy of copies.toSorted((left, right) => depth(left) - depth(right)))
          if (graph.getNode(copy.id) === copy) syncCopyFromSource(graph, copy, removals)
      })
    })
  } finally {
    syncing.delete(componentId)
  }
}

/** Makes an instance's layers its own and turns it into a frame. */
function detach(graph: SceneGraph, instance: SceneNode): ReadonlyMap<string, string> {
  const renames = adoptCopies(graph, instance)
  graph.updateNode(instance.id, {
    type: 'FRAME',
    componentId: null,
    instanceOverrides: createInstanceOverrideState()
  })
  return renames
}

/**
 * Turns an instance into a frame holding its layers as layers of their own; nested instances
 * among them become instances of their own, keeping what makes them differ from their
 * components. Detaching a copy of a nested instance detaches the instances it sits in first, as
 * in Figma, which gives it a new id. Returns the frame.
 */
export function detachInstance(graph: SceneGraph, instanceId: string): SceneNode | undefined {
  const instance = graph.nodes.get(instanceId)
  if (instance?.type !== 'INSTANCE') return undefined
  const address = parseInstanceLayerId(instance.id)
  if (!address) {
    detach(graph, instance)
    return instance
  }
  const owner = graph.nodes.get(address.owner)
  if (owner?.type !== 'INSTANCE') return undefined
  // Detaching the owner leaves this copy an instance inside fewer instances, under a new id.
  const renames = detach(graph, owner)
  return detachInstance(graph, renames.get(instanceId) ?? instanceId)
}

export function getMainComponent(graph: SceneGraph, instanceId: string): SceneNode | undefined {
  const node = graph.nodes.get(instanceId)
  if (!node?.componentId) return undefined
  return graph.nodes.get(node.componentId)
}

export function getInstances(graph: SceneGraph, componentId: string): SceneNode[] {
  const ids = graph.instanceIndex.get(componentId)
  if (!ids) return []
  const instances: SceneNode[] = []
  for (const id of ids) {
    const node = graph.nodes.get(id)
    if (node) instances.push(node)
  }
  return instances
}

/**
 * The fields `changes` overrides on an instance layer. New strokes that change only what the
 * layer's line fields say override those fields, not the paints (`changesMoreThanStrokeLines`).
 */
export function instanceOverrideFields(node: SceneNode, changes: Partial<SceneNode>): string[] {
  const keys = Object.keys(changes)
  const fields =
    !changes.strokes || changesMoreThanStrokeLines(node, changes)
      ? keys
      : keys.filter((field) => field !== 'strokes')
  return [...fields, ...bindingOverrideFields(node, changes)]
}

/**
 * The override field of each binding `changes` sets or removes on the layer, which an edit claims
 * beside `boundVariables`, as `unbindVariable` does, so the layer's other bindings keep following
 * the component.
 */
export function bindingOverrideFields(node: SceneNode, changes: Partial<SceneNode>): string[] {
  const bindings = changes.boundVariables
  if (!bindings) return []
  return uniq([...Object.keys(node.boundVariables), ...Object.keys(bindings)])
    .filter((field) => node.boundVariables[field] !== bindings[field])
    .map(bindingOverrideField)
}

/**
 * Drops `field` from every instance that claims it for the layer, as a binding authored on the
 * layer takes over from a literal value its instance kept.
 */
export function forgetInstanceOverride(graph: SceneGraph, nodeId: string, field: string): void {
  const node = graph.getNode(nodeId)
  const target = node && overrideTarget(graph, node)
  if (!target || !hasOverrideAt(target.owner.instanceOverrides, target.path, field)) return
  const overrides = cloneInstanceOverrideState(target.owner.instanceOverrides)
  deleteInstanceOverride(overrides, target.path, field)
  graph.updateNode(target.owner.id, { instanceOverrides: overrides })
}

/**
 * Records `fields` of a layer inside an instance as overridden, on its outermost instance, with
 * the values the layer shows now; call it after the edit. A field recorded already takes its
 * new value.
 */
export function recordInstanceOverride(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  writeOverrideValues(graph, nodeId, fields, true)
}

/**
 * Gives the fields among `fields` that a layer inside an instance already overrides the values
 * it shows now: a change that follows the layer's source, such as a style it uses, keeps what the
 * instance claims in step with what it draws, and claims nothing new.
 */
export function refreshInstanceOverrideValues(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  writeOverrideValues(graph, nodeId, fields, false)
}

function writeOverrideValues(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>,
  claim: boolean
): void {
  const node = graph.nodes.get(nodeId)
  const target = node && overrideTarget(graph, node)
  if (!target) return
  const { owner, path } = target
  const written = uniq([...fields])
  const { changed, dropped }: { changed: [string, unknown][]; dropped: string[] } =
    claim && written.includes('interactions')
      ? interactionOverrideChanges(graph, node, owner.instanceOverrides, path)
      : { changed: [], dropped: [] }
  for (const field of written) {
    if (field === 'interactions') continue
    if (!isOverridableField(field) && overriddenBindingField(field) === null) continue
    const recorded = hasOverrideAt(owner.instanceOverrides, path, field)
    if (!recorded && !claim) continue
    const value = layerOverrideValue(node, field)
    if (!recorded || !isEqual(getOverrideAt(owner.instanceOverrides, path, field), value))
      changed.push([field, value])
  }
  if (changed.length === 0 && dropped.length === 0) return

  // A new state rather than an edit of the old one, so a preview that captured the old state
  // puts it back on cancel. Its values are shared, as a slider records one on every frame.
  const overrides = copyInstanceOverrideState(owner.instanceOverrides)
  for (const field of dropped) deleteInstanceOverride(overrides, path, field)
  for (const [field, value] of changed) setInstanceOverride(overrides, path, field, value)
  graph.updateNode(owner.id, { instanceOverrides: overrides })
}
