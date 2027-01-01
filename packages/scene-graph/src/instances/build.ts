// Building the copies an instance shows, named by their paths, for creation, sync, and swap.
import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { cloneNodeProps, type NodeCloneMode } from '../copy'
import type { SceneGraph } from '../graph'
import { isOwnedSlotContent } from '../slots/frames'
import { textCacheInvalidationChanges } from '../text/picture'
import type { SceneNode } from '../types'
import {
  resolvedNumericBindings,
  resolvedValueBindings,
  resolvesToNumber
} from '../variables/bindings'
import { copyAppliedBoundPaints } from '../variables/paints'
import { boundSizeChanges } from '../variables/size'
import { createStyleBindingLookup, effectiveBoundVariables } from '../variables/style-bindings'
import { hasLayerOverride, isSwappedAt } from './addressing'
import { heldCopy } from './adopt'
import { assignedFieldValues, propertyDrivenFields } from './assignments'
import { remeasureChangedText } from './content-size'
import { sourceInTargetCoordinates } from './coordinates'
import { shownInteractions } from './interactions'
import { copyLayerId, instanceScope, parseInstanceLayerId, type InstanceScope } from './layer-ids'
import { instanceMainComponent } from './main-component'
import {
  createInstanceOverrideState,
  getInstanceOverride,
  instanceOverridesAt,
  swappedInMissingComponent,
  type OverridePath
} from './overrides'
import { overrideValueChanges, recordedBindingChanges } from './overrides/values'
import { hasOwnContent, referencesWithoutOwnContent } from './own-content'
import { claimedPluginData } from './plugin-data-claims'
import { applySyncedStrokeLines } from './synced-fields'

/**
 * Where copies are made: the outermost instance, which records the overrides of every copy in
 * it, and the scope that names them.
 */
export interface CopyScope {
  readonly owner: SceneNode
  readonly scope: InstanceScope
}

/** The scope that names the copies `instance` shows, or undefined when its owner is missing. */
export function copyScopeOf(graph: SceneGraph, instance: SceneNode): CopyScope | undefined {
  const scope = instanceScope(instance)
  const owner = graph.getNode(scope.owner)
  return owner ? { owner, scope } : undefined
}

/** The path a copy's id names in its owner, empty for a layer that is not a copy. */
export function copyPath(node: Pick<SceneNode, 'id'>): OverridePath {
  return parseInstanceLayerId(node.id)?.path ?? []
}

/**
 * The component an instance copy shows: the one its owner swapped in, or the one the layer it
 * copies shows. Only instances name a component.
 */
export function shownComponentId(
  graph: SceneGraph,
  owner: SceneNode,
  path: OverridePath,
  source: SceneNode
): string | null {
  if (source.type !== 'INSTANCE') return null
  const swapped = getInstanceOverride(owner.instanceOverrides, path, 'componentId')
  if (typeof swapped === 'string') return swapped
  if (swappedInMissingComponent(swapped)) {
    return null
  }
  return instanceMainComponent(graph, source)?.id ?? source.componentId
}

/** Whether an instance copy shows the component its owner swapped in. */
export function isSwappedIn(context: CopyScope, copy: SceneNode): boolean {
  return copy.type === 'INSTANCE' && isSwappedAt(context.owner, copyPath(copy))
}

/**
 * Whether an instance takes its contents from its component directly: an outermost one, one
 * its owner swapped, or one in slot content its instance owns. Any other copy of a nested
 * instance takes them from the layer it copies.
 */
export function syncsFromComponent(graph: SceneGraph, instance: SceneNode): boolean {
  const address = parseInstanceLayerId(instance.id)
  if (!address) return true
  const owner = graph.getNode(address.owner)
  return !owner || isSwappedAt(owner, address.path) || isOwnedSlotContent(graph, instance)
}

/**
 * Makes the copy of `source` in `targetParent`, without its layers. A copy is named by what it
 * copies, so one that exists already is that copy.
 */
export function createCopy(
  graph: SceneGraph,
  context: CopyScope,
  source: SceneNode,
  sourceParent: SceneNode,
  targetParent: SceneNode,
  mode: NodeCloneMode = 'deep'
): SceneNode {
  const id = copyLayerId(graph, context.scope, source)
  const existing = heldCopy(graph, context.owner, id)
  if (existing) return existing
  const componentScale =
    (source.componentScale * targetParent.componentScale) / sourceParent.componentScale
  // Passing the source marks the props as a copy's: no provenance or status of its own.
  const scaled = sourceInTargetCoordinates(source, componentScale)
  const props = cloneNodeProps(scaled, source.id, mode)
  const path = parseInstanceLayerId(id)?.path ?? []
  // Numbers the owner binds anew, which show what they resolve to where the copy sits.
  let rebound: (keyof SceneNode)[] = []
  // Text and visibility the owner binds anew, and no property drives, which show their variables.
  let reboundValues: ('text' | 'visible')[] = []
  // A layer its owner overrides, such as one a swap or a variant switch carried overrides to,
  // shows them from the start.
  const { layers } = context.owner.instanceOverrides
  const ownContent = hasOwnContent(source)
  if (ownContent) {
    props.componentPropertyReferences = referencesWithoutOwnContent(source)
  }
  if ((layers.size > 0 || ownContent) && path.length > 0) {
    // Where the copy will sit, so the assignments around it are found before it exists.
    const placed = { ...source, id, parentId: targetParent.id }
    const driven = propertyDrivenFields(graph, placed, source)
    const overridden = instanceOverridesAt(context.owner.instanceOverrides, path)
    // Bindings first: a field the owner unbinds shows the value it records.
    const bindings = recordedBindingChanges(overridden, scaled, componentScale)
    if (bindings) {
      Object.assign(props, bindings)
      rebound = newlyBoundNumbers(scaled.boundVariables, bindings.boundVariables)
      reboundValues = VALUE_BINDING_FIELDS.filter(
        (field) =>
          !driven.has(field) &&
          !overridden.has(field) &&
          Object.hasOwn(bindings.boundVariables, field) &&
          bindings.boundVariables[field] !== scaled.boundVariables[field]
      )
    }
    const recorded = overrideValueChanges(
      overridden,
      componentScale,
      props.boundVariables ?? source.boundVariables,
      (field) => driven.has(field)
    )
    // A field a property drives shows what the instances around it assign, as a sync shows it.
    if (driven.size > 0) Object.assign(recorded, assignedFieldValues(graph, placed, source))
    remeasureChangedText(recorded, source)
    Object.assign(props, recorded)
    if (recorded.text !== undefined) {
      Object.assign(props, textCacheInvalidationChanges(source, { text: recorded.text }))
    }
    // Other modes change what every binding resolves to, not only the new ones.
    if (recorded.variableModes && !isEqual(recorded.variableModes, scaled.variableModes)) {
      const bound = props.boundVariables ?? scaled.boundVariables
      // A text also follows what its style binds, unless its owner records a value for the field.
      const { type } = source
      const textStyleId = props.textStyleId ?? null
      const followed = effectiveBoundVariables(
        { type, textStyleId, boundVariables: bound },
        createStyleBindingLookup(graph)
      )
      rebound = newlyBoundNumbers({}, followed).filter((field) => !Object.hasOwn(recorded, field))
      reboundValues = VALUE_BINDING_FIELDS.filter(
        (field) => !driven.has(field) && !overridden.has(field) && Object.hasOwn(bound, field)
      )
    }
    // Strokes win over line fields on creation, so recorded line fields go on the strokes too.
    applySyncedStrokeLines(source, props, (field) => Object.hasOwn(recorded, field))
  }
  const componentId = shownComponentId(graph, context.owner, path, source)
  // An empty path is the owner's own, whose overrides are not the layer's.
  const claimed: ReadonlyMap<string, unknown> =
    path.length > 0 ? instanceOverridesAt(context.owner.instanceOverrides, path) : new Map()
  const copy = graph.createNode(
    source.type,
    targetParent.id,
    {
      ...props,
      componentId,
      interactions: shownInteractions(graph, source, componentId, claimed),
      pluginData: claimedPluginData(source.pluginData, claimed),
      // A copy records no overrides; its owner holds them for every layer inside it.
      instanceOverrides: createInstanceOverrideState(),
      componentScale
    },
    id
  )
  copyAppliedBoundPaints(source, copy)
  if (rebound.length > 0 || reboundValues.length > 0) {
    // Resolved once the copy sits in the graph, whose modes decide the value, as a sync does.
    const resolved = pick(resolvedNumericBindings(graph, copy), rebound)
    const overridden = (field: string) => hasLayerOverride(graph, copy, field)
    const sized = boundSizeChanges(graph, copy, resolved, copy.boundVariables, overridden)
    const values = pick(resolvedValueBindings(graph, copy), reboundValues)
    graph.updateNode(copy.id, { ...resolved, ...sized, ...values })
  }
  return copy
}

/** The fields whose bindings resolve to a value other than a number. */
const VALUE_BINDING_FIELDS = ['text', 'visible'] as const

/** Numeric fields `next` binds to a variable `previous` did not bind them to. */
function newlyBoundNumbers(
  previous: SceneNode['boundVariables'],
  next: SceneNode['boundVariables']
): (keyof SceneNode)[] {
  return Object.entries(next)
    .filter(([field, variableId]) => resolvesToNumber(field) && previous[field] !== variableId)
    .map(([field]) => field as keyof SceneNode)
}

/**
 * Where an instance copy's layers come from: the component swapped in, whose layers are named
 * from the copy, or the layer it copies.
 */
export function contentsOf(
  graph: SceneGraph,
  context: CopyScope,
  copy: SceneNode,
  source: SceneNode
): { source: SceneNode; context: CopyScope } | undefined {
  if (!isSwappedIn(context, copy)) return { source, context }
  const component = copy.componentId ? graph.getNode(copy.componentId) : undefined
  return component
    ? { source: component, context: { owner: context.owner, scope: instanceScope(copy) } }
    : undefined
}

/** True when copying `sourceParent` into `targetParent` would copy a layer into itself. */
export function isCyclicCopy(
  graph: SceneGraph,
  sourceParent: SceneNode,
  targetParent: SceneNode
): boolean {
  return sourceParent.id === targetParent.id || graph.isDescendant(targetParent.id, sourceParent.id)
}

/** Makes the copies of `sourceParent`'s layers in `targetParent`, and their layers. */
export function createCopies(
  graph: SceneGraph,
  context: CopyScope,
  sourceParent: SceneNode,
  targetParent: SceneNode,
  mode: NodeCloneMode = 'deep'
): void {
  // A component that contains itself, directly or through a cycle of instances, would copy
  // without end; such a layer is left without copies.
  if (isCyclicCopy(graph, sourceParent, targetParent)) return
  for (const source of graph.getChildren(sourceParent.id)) {
    const copy = createCopy(graph, context, source, sourceParent, targetParent, mode)
    const contents = contentsOf(graph, context, copy, source)
    if (contents && contents.source.childIds.length > 0)
      createCopies(graph, contents.context, contents.source, copy, mode)
  }
}
