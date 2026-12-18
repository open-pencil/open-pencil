import { uniq } from 'es-toolkit/array'
import { omitBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { NodeCloneMode } from '../copy'
import type { SceneGraph } from '../graph'
import { fitPlacedBooleans } from '../group-bounds'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  sharedResizeSnapshot
} from '../resize'
import { slotScope } from '../slots/content'
import {
  detachOwnedSlotContent,
  ownsSlotContent,
  restoreOwnedSlotContent,
  type ParkedSlotContent
} from '../slots/frames'
import { changesMoreThanStrokeLines } from '../strokes'
import type { SceneNode } from '../types'
import { applyBoundPaintColorsIn, keepCopyBoundPaints } from '../variables/paints'
import { keepOwnContentSize } from './content-size'
import { sourceInTargetCoordinates } from './coordinates'
import {
  createInstanceSyncContext,
  groupCopyRemovals,
  hasDoubledCopies,
  removeLeftoverCopies
} from './copies'
import { canCreateInstance } from './cycles'
import { INSTANCE_OVERRIDE_FIELDS, INSTANCE_ROOT_SYNC_PROPS } from './fields'
import { findInstanceAncestor, instanceMainComponent } from './main-component'
import {
  clearInstanceOverrides,
  cloneInstanceOverrideState,
  bindingOverrideField,
  deleteInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride as hasNodeInstanceOverride,
  overriddenBindingField,
  setInstanceOverride,
  type InstanceOverrideState
} from './overrides'
import {
  bindingProtection,
  enclosingInstanceOverrideFields,
  isProtectedSyncField,
  syncBindingFields
} from './protection'
import { keepOwnShareSizes } from './shares'
import { walkInstanceSources } from './source-walk'
import { followComponentLayers } from './swap'
import {
  applySyncedStrokeLines,
  cloneChildrenWithMapping,
  copyProp,
  syncChildren,
  updateSyncedProps,
  withSyncedStyleBindings
} from './sync'

export { canCreateInstance, createsComponentCycle, cycleSafeParent } from './cycles'
export { keepUsedMainComponents, unusedKeptComponents, usedMainComponents } from './deleted'
export { hasInstanceOverride } from './enclosing-overrides'
export { findInstanceAncestor, instanceMainComponent } from './main-component'
export { copySources, findCopy, resolveCopyPath } from './lookup'
export {
  INSTANCE_FOLLOWED_FIELDS,
  INSTANCE_OVERRIDE_FIELDS,
  INSTANCE_SYNC_FIELDS,
  INSTANCE_SYNC_PROPS,
  INSTANCE_SYNC_TEXT_PROPS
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

  cloneChildrenWithMapping(graph, component.id, instance.id)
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
  cloneChildrenWithMapping(graph, componentId, instanceId, mode)
}

/**
 * A nested instance's link to the enclosing component's record is its `componentId` when it
 * was populated by cloning. A swap replaces that field, so keep the correspondence as the
 * owner's `sourceComponentId` override and record the swap itself; materialized documents
 * already carry the correspondence and only gain the swap.
 */
function recordNestedSwap(graph: SceneGraph, instance: SceneNode, componentId: string): void {
  const owner = instance.parentId ? findInstanceAncestor(graph, instance.parentId) : undefined
  if (!owner) return
  const existing = getInstanceOverride(
    owner.instanceOverrides,
    owner.id,
    instance.id,
    'sourceComponentId'
  )
  if (typeof existing !== 'string' && instance.componentId)
    setInstanceOverride(
      owner.instanceOverrides,
      owner.id,
      instance.id,
      'sourceComponentId',
      instance.componentId
    )
  setInstanceOverride(owner.instanceOverrides, owner.id, instance.id, 'componentId', componentId)
  graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
}

/** Adds, nearest first, the overrides each instance from `layerId` up to `templateId` holds on it. */
function collectOwnerOverrides(
  graph: SceneGraph,
  fields: Map<string, unknown>,
  layerId: string,
  templateId: string
): void {
  graph.closest(layerId, (owner) => {
    if (owner.type === 'INSTANCE') {
      const own =
        owner.id === layerId
          ? owner.instanceOverrides.self
          : owner.instanceOverrides.descendants.get(layerId)
      for (const [field, value] of own ?? []) if (!fields.has(field)) fields.set(field, value)
    }
    return owner.id === templateId
  })
}

/**
 * The fields the template, or an instance inside it, overrides on one of its layers: what the
 * layer shows that its own component does not, such as a label's text or a binding. Each copy
 * level keys its overrides by the layers it copies, so the layer and its template are followed
 * down to where each was made, as a tab in a Tabs component in a Dialog carries the Tabs
 * component's label.
 */
function templateOverrides(
  graph: SceneGraph,
  template: SceneNode,
  layer: SceneNode
): Map<string, unknown> {
  const fields = new Map<string, unknown>()
  let level: SceneNode | undefined = template
  let source: SceneNode | undefined = layer
  for (let depth = 0; level?.type === 'INSTANCE' && source && depth < graph.nodes.size; depth++) {
    collectOwnerOverrides(graph, fields, source.id, level.id)
    level = level.componentId ? graph.getNode(level.componentId) : undefined
    source = source.componentId ? graph.getNode(source.componentId) : undefined
  }
  return fields
}

/** Whether adoption keeps a field: one an edit records, or a binding's own marker. */
function isAdoptedField(field: string): boolean {
  return (
    (INSTANCE_OVERRIDE_FIELDS as readonly string[]).includes(field) ||
    overriddenBindingField(field) !== null
  )
}

/**
 * A copy nested in an outer instance shows what the component it sits in set on its layers, such
 * as a tab's label, through the layers it copies: overrides the template holds, or an instance
 * inside it, such as a caption's. Records those fields, bindings included, as overrides the copy
 * holds for its layers before a swap relinks it to another component. The swap keeps what the
 * instance it swaps records, even a value equal to the layer it copies, so they stay, as Figma
 * keeps a template's overrides across a nested swap.
 */
function adoptTemplateOverrides(graph: SceneGraph, copy: SceneNode): void {
  const template = copy.componentId ? graph.getNode(copy.componentId) : undefined
  if (template?.type !== 'INSTANCE') return
  let overrides: InstanceOverrideState | undefined
  for (const { node } of graph.flattenTree(copy.id)) {
    const layer = node.id === copy.id ? undefined : graph.getNode(node.componentId ?? '')
    if (!layer) continue
    for (const [field, value] of templateOverrides(graph, template, layer)) {
      const current = overrides ?? copy.instanceOverrides
      if (!isAdoptedField(field) || hasNodeInstanceOverride(current, copy.id, node.id, field))
        continue
      // A new state rather than an edit of the old one, so a preview that captured the old
      // state puts it back on cancel.
      overrides ??= cloneInstanceOverrideState(copy.instanceOverrides)
      setInstanceOverride(overrides, copy.id, node.id, field, value)
    }
  }
  if (overrides) graph.updateNode(copy.id, { instanceOverrides: overrides })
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
  return instance.componentId ? graph.nodes.get(instance.componentId) : undefined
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
  const own = ownSyncedProps(graph, instance, source)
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

/** What an instance takes from its component, and which fields it keeps as its own. */
function ownSyncedProps(
  graph: SceneGraph,
  instance: SceneNode,
  source: SceneNode
): { updates: Partial<SceneNode>; kept: (field: string) => boolean } {
  const enclosing = enclosingInstanceOverrideFields(graph, instance)
  enclosing.push(new Set(instance.instanceOverrides.self.keys()))
  const protectedField = bindingProtection(enclosing)
  const updates: Partial<SceneNode> = {}
  syncBindingFields(instance, source, updates, protectedField)
  const kept = (key: string) => isProtectedSyncField(instance, key, protectedField)
  for (const key of INSTANCE_ROOT_SYNC_PROPS) {
    if (key !== 'boundVariables' && !kept(key)) {
      copyProp(updates, source, key)
    }
  }
  keepOwnShareSizes(graph, updates, instance)
  return { updates, kept }
}

const syncingComponentsByGraph = new WeakMap<SceneGraph, Set<string>>()

export function syncInstances(graph: SceneGraph, componentId: string): void {
  const component = graph.nodes.get(componentId)
  if (component?.type === 'COMPONENT')
    syncInstancesOf(graph, component, getInstances(graph, componentId))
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

/** Syncs one instance from its component, as `syncInstances` does for every instance. */
export function syncInstance(graph: SceneGraph, instanceId: string): void {
  const instance = graph.nodes.get(instanceId)
  if (instance?.type !== 'INSTANCE' || !instance.componentId) return
  const source = graph.nodes.get(instance.componentId)
  if (source?.type === 'INSTANCE' && instance.parentId) {
    // Claiming a slot keeps the template instance's link and its local values.
    const scope = slotScope(graph, instance.parentId)
    if (scope.kind !== 'slot' || !ownsSlotContent(graph, scope.frame)) return
    if (!instanceMainComponent(graph, instance) || graph.isDescendant(source.id, instance.id))
      return
  } else if (source?.type !== 'COMPONENT') return
  syncInstancesOf(graph, source, [instance])
}

/**
 * Syncs each instance under `rootId` that holds two copies of one component layer, which removes
 * the later copies. Outer instances go first: their sync reaches the copies of the instances they
 * hold, whose own link is to a layer of the component, not to a component.
 * Returns how many instances it synced.
 */
export function repairDoubledCopies(graph: SceneGraph, rootId: string): number {
  let repaired = 0
  const visit = (id: string): void => {
    const node = graph.nodes.get(id)
    if (!node) return
    if (
      node.type === 'INSTANCE' &&
      getMainComponent(graph, node.id)?.type === 'COMPONENT' &&
      hasDoubledCopies(graph, node)
    ) {
      syncInstance(graph, node.id)
      repaired++
    }
    // A list of its own: the sync above can remove copies from the instance.
    for (const child of graph.getChildren(node.id)) visit(child.id)
  }
  visit(rootId)
  return repaired
}

function syncInstancesOf(
  graph: SceneGraph,
  component: SceneNode,
  instances: Iterable<SceneNode>
): void {
  const componentId = component.id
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
        for (const instance of instances) {
          const source = sourceInTargetCoordinates(component, instance.componentScale, instance)
          const { updates, kept } = ownSyncedProps(graph, instance, source)
          // An instance that hugs its layers sizes to what it shows, not to the component.
          keepOwnContentSize(graph, updates, instance, source)
          updateSyncedProps(graph, instance, updates, kept)
          const context = createInstanceSyncContext(instance.id, instance.instanceOverrides)
          syncChildren(graph, component.id, instance.id, instance.instanceOverrides, context)
          removeLeftoverCopies(graph, context, removals)
        }
      })
    })
  } finally {
    syncing.delete(componentId)
  }
}

export function detachInstance(graph: SceneGraph, instanceId: string): void {
  const node = graph.nodes.get(instanceId)
  if (node?.type !== 'INSTANCE') return
  graph.willChangeNode(node)
  for (const nested of outermostNestedInstances(graph, node))
    adoptNestedOverrides(graph, node, nested)
  if (node.componentId) {
    graph.instanceIndex.get(node.componentId)?.delete(instanceId)
  }
  node.type = 'FRAME'
  node.componentId = null
  clearInstanceOverrides(node.instanceOverrides)
}

// A swap's bookkeeping belongs to the instance enclosing the swapped one, never to the swapped one.
const OWNER_ONLY_FIELDS = new Set(['componentId', 'sourceComponentId'])

function outermostNestedInstances(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  return graph
    .getChildren(instance.id)
    .flatMap((child) =>
      child.type === 'INSTANCE' ? [child] : outermostNestedInstances(graph, child)
    )
}

/**
 * An instance a detached one holds stands on its own once that one is a frame, and so must what
 * makes it differ from its component. Cloned in, it kept the overrides of the instance it copies,
 * under that instance's layers; those, and the ones the detached instance recorded on its layers,
 * now go under its own.
 */
function adoptNestedOverrides(graph: SceneGraph, detached: SceneNode, nested: SceneNode): void {
  const ownLayer = new Map<string, string>()
  walkInstanceSources(graph, nested, (source, target) => {
    ownLayer.set(source.id, target.id)
    return true
  })
  const { self, descendants: kept } = cloneInstanceOverrideState(nested.instanceOverrides)
  const outer = cloneInstanceOverrideState(detached.instanceOverrides).descendants
  const descendants = new Map<string, Map<string, unknown>>()
  const claim = (layerId: string, fields: Map<string, unknown>): void => {
    const merged = descendants.get(layerId)
    if (!merged) descendants.set(layerId, fields)
    else for (const [field, value] of fields) merged.set(field, value)
  }
  // What was recorded on its own layers is more recent than what it copied, so it is laid on top.
  for (const [layerId, fields] of kept)
    if (ownLayer.has(layerId)) claim(ownLayer.get(layerId) ?? layerId, fields)
  for (const [layerId, fields] of kept) if (!ownLayer.has(layerId)) claim(layerId, fields)
  for (const [layerId, fields] of outer) {
    if (layerId === nested.id) {
      for (const [field, value] of fields) if (!OWNER_ONLY_FIELDS.has(field)) self.set(field, value)
    } else if (graph.isDescendant(layerId, nested.id)) claim(layerId, fields)
  }
  graph.updateNode(nested.id, { instanceOverrides: { self, descendants } })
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
  graph.closest(nodeId, (owner) => {
    if (
      owner.type === 'INSTANCE' &&
      hasNodeInstanceOverride(owner.instanceOverrides, owner.id, nodeId, field)
    ) {
      const overrides = cloneInstanceOverrideState(owner.instanceOverrides)
      deleteInstanceOverride(overrides, owner.id, nodeId, field)
      graph.updateNode(owner.id, { instanceOverrides: overrides })
    }
    return false
  })
}

export function recordInstanceOverride(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  const instance = findInstanceAncestor(graph, nodeId)
  if (!instance) return

  const relevant = [...fields].filter(
    (field) =>
      (INSTANCE_OVERRIDE_FIELDS as readonly string[]).includes(field) ||
      overriddenBindingField(field) !== null
  )

  const added = relevant.filter(
    (field) => !hasNodeInstanceOverride(instance.instanceOverrides, instance.id, nodeId, field)
  )
  if (added.length === 0) return

  // A new state rather than an edit of the old one, so a preview that captured the old state
  // puts it back on cancel.
  const overrides = cloneInstanceOverrideState(instance.instanceOverrides)
  for (const field of added) setInstanceOverride(overrides, instance.id, nodeId, field)
  graph.updateNode(instance.id, { instanceOverrides: overrides })
}
