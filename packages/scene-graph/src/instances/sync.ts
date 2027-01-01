// Synchronizing the copies an instance shows with the layers they copy, matched by their ids.
import { isEqual } from 'es-toolkit/predicate'

import { SIZE_FIELDS } from '../fields/geometry'
import type { SceneGraph } from '../graph'
import { isOwnedSlotContent, ownsSlotContent, slotPropertyId } from '../slots/frames'
import type { SceneNode } from '../types'
import { applyBoundPaintColors, applyBoundPaintColorsIn } from '../variables/paints'
import { layerBindingsInEffect } from '../variables/style-bindings'
import { componentLayerAt, overriddenFields } from './addressing'
import { adoptLayers, heldCopy } from './adopt'
import {
  applyEnclosingAssignments,
  applyOwnEnclosingAssignments,
  assignedFieldValues,
  propertyDrivenFields
} from './assignments'
import {
  contentsOf,
  copyPath,
  copyScopeOf,
  createCopies,
  createCopy,
  isCyclicCopy,
  isSwappedIn,
  shownComponentId,
  syncsFromComponent,
  type CopyScope
} from './build'
import { syncedContentMarks } from './content-marks'
import { keepOwnContentSize, remeasureChangedText } from './content-size'
import { sourceInTargetCoordinates } from './coordinates'
import {
  createInstanceSyncContext,
  removeLeftoverCopies,
  restoreRemovedCopy,
  type CopyRemovals,
  type InstanceSyncContext
} from './copies'
import { sourceWithEffectiveComponent } from './effective-source'
import { shownInteractions } from './interactions'
import { copyLayerId, instanceScope, parseInstanceLayerId } from './layer-ids'
import { ownsFillField } from './main-component'
import { bindingOverrideField, instanceOverridesAt } from './overrides'
import { overrideValueChanges, recordedBindingChanges } from './overrides/values'
import { referencesWithoutOwnContent } from './own-content'
import { fitCopiedGroup } from './placement'
import {
  copyProtection,
  isProtectedSyncField,
  NOTHING_PROTECTED,
  syncBindingFields
} from './protection'
import {
  copySyncedFields,
  resolveSyncedBindings,
  styleBindingsOf,
  updateSyncedProps
} from './synced-fields'
import { followVectorGeometry } from './vector-geometry'

export interface MatchedCopy {
  compParent: SceneNode
  instParent: SceneNode
  compChild: SceneNode
  instChild: SceneNode
}

/**
 * What a copy keeps through a sync: the fields its owner overrides at its path. A swapped copy of
 * a nested instance also keeps the paints the layer it copies overrides on itself, as Figma keeps
 * a template's fill across a swap; an unswapped copy takes them from that layer.
 */
export function ownerProtection(
  graph: SceneGraph,
  context: CopyScope,
  copy: SceneNode,
  source: SceneNode
): (field: string) => boolean {
  const own = copyProtection(instanceOverridesAt(context.owner.instanceOverrides, copyPath(copy)))
  if (!isSwappedIn(context, copy)) return own
  const template = overriddenFields(graph, source)
  if (template.size === 0) return own
  return (field) => own(field) || ownsFillField(template, field)
}

const NOTHING_RECORDED: ReadonlyMap<string, unknown> = new Map()

/**
 * What the owner records for a copy. A layer of the instance's own that a swap matched by name
 * has no path, and the owner's own record is not its.
 */
function recordedAt(context: CopyScope, copy: SceneNode): ReadonlyMap<string, unknown> {
  const { layers } = context.owner.instanceOverrides
  const path = copyPath(copy)
  return layers.size === 0 || path.length === 0
    ? NOTHING_RECORDED
    : instanceOverridesAt(context.owner.instanceOverrides, path)
}

/**
 * Whether a copy's own binding of a field still decides it once the sync is done: not one its owner
 * records as removed, nor a text's while the text style it then uses decides the field.
 */
function ownBindingDecides(
  graph: SceneGraph,
  { compChild, instChild }: MatchedCopy,
  field: string,
  overridden: ReadonlyMap<string, unknown>,
  protectedField: (field: string) => boolean
): boolean {
  if (overridden.get(bindingOverrideField(field)) === null) return false
  if (instChild.type !== 'TEXT') return true
  const styled = protectedField('textStyleId') ? instChild : compChild
  const recorded = overridden.get('textStyleId')
  const textStyleId = typeof recorded === 'string' ? recorded : styled.textStyleId
  const { type, boundVariables } = instChild
  const own = { type, boundVariables, textStyleId }
  return Object.hasOwn(layerBindingsInEffect(own, styleBindingsOf(graph)), field)
}

/**
 * Brings one copy's fields up to date with the layer it copies. An instance copy also takes the
 * component it shows. Returns whether its constraints placed it elsewhere than the layer.
 */
export function syncCopy(
  graph: SceneGraph,
  context: CopyScope,
  matched: MatchedCopy,
  protectedField: (field: string) => boolean
): boolean {
  const { compParent, instParent, compChild, instChild } = matched
  const driven = propertyDrivenFields(graph, instChild, compChild)
  const overridden = recordedAt(context, instChild)
  // A field its owner rebinds, as a record that arrived without the copy does, shows what the
  // recorded variable resolves to; a binding the copy holds already keeps the value it shows.
  const rebound = (key: string) => {
    const variable = overridden.get(bindingOverrideField(key))
    return typeof variable === 'string' && variable !== instChild.boundVariables[key]
  }
  const kept =
    driven.size === 0 && protectedField === NOTHING_PROTECTED
      ? NOTHING_PROTECTED
      : (key: string) =>
          driven.has(key) ||
          (isProtectedSyncField(instChild, key, protectedField) &&
            !rebound(key) &&
            (protectedField(key) ||
              ownBindingDecides(graph, matched, key, overridden, protectedField)))
  const componentScale =
    (compChild.componentScale * instParent.componentScale) / compParent.componentScale
  const shown = shownComponentId(graph, context.owner, copyPath(instChild), compChild)
  // A swapped copy shows its own component; any other takes the one its layer shows, which a
  // relinked copy is about to follow.
  const effectiveSource = isSwappedIn(context, instChild)
    ? sourceWithEffectiveComponent(graph, compChild, instChild, shown)
    : compChild
  const source = sourceInTargetCoordinates(effectiveSource, componentScale, instChild)
  // Which properties a layer serves is the component's to say; a slot or exposed layer
  // created on the component becomes one in every instance.
  const updates: Partial<SceneNode> = {}
  if (instChild.componentScale !== componentScale) {
    updates.componentScale = componentScale
  }
  const references = referencesWithoutOwnContent(compChild)
  if (!isEqual(instChild.componentPropertyReferences, references)) {
    updates.componentPropertyReferences = structuredClone(references)
  }
  if (instChild.type === 'INSTANCE' && compChild.type !== 'INSTANCE') {
    // The layer was detached inside the component, so its copy is a frame too, whose layers
    // copy the component's own.
    updates.type = compChild.type
    updates.componentId = null
  } else if (instChild.type === 'INSTANCE' && shown !== instChild.componentId) {
    updates.componentId = shown
  }
  syncBindingFields(instChild, source, updates, protectedField)
  // The bindings its owner records, which may have arrived without the copy, as from a
  // collaborator or an undo, as a new copy shows them.
  const bindings = recordedBindingChanges(
    overridden,
    source,
    componentScale,
    updates.boundVariables && updates.variableBindingScales
      ? {
          boundVariables: updates.boundVariables,
          variableBindingScales: updates.variableBindingScales
        }
      : instChild
  )
  if (bindings) Object.assign(updates, bindings)
  // The copy shows what its owner records for it, except where a property or a variable decides.
  const recorded = overrideValueChanges(
    overridden,
    componentScale,
    updates.boundVariables ?? instChild.boundVariables,
    (key) => driven.has(key)
  )
  recorded.interactions = shownInteractions(graph, compChild, shown, overridden)
  const placement = copySyncedFields(graph, updates, instChild, source, {
    compParent,
    instParent,
    factor: componentScale / compChild.componentScale,
    skip: kept,
    sizesFromShownComponent: SIZE_FIELDS.filter((key) => effectiveSource[key] !== compChild[key]),
    recorded
  })
  // So are the marks only plugin data keeps, such as its icon or what it is in a listing, as the
  // paints they belong to follow. A swapped copy shows another component, so keeps its own.
  const pluginData = syncedContentMarks({
    copy: instChild,
    layer: compChild,
    synced: {
      fills: updates.fills ?? instChild.fills,
      strokes: updates.strokes ?? instChild.strokes,
      effects: updates.effects ?? instChild.effects
    },
    kept,
    swapped: effectiveSource !== compChild
  })
  if (pluginData) updates.pluginData = pluginData
  Object.assign(updates, assignedFieldValues(graph, instChild, compChild))
  const resolve = () => resolveSyncedBindings(graph, instChild, updates, kept, source)
  const resolvedText = instChild.type === 'TEXT' ? resolve() : undefined
  remeasureChangedText(updates, instChild)
  keepOwnContentSize(graph, updates, instChild, source, placement)
  // The path is drawn at the size the copy ends up with, which content sizing can keep as its own.
  followVectorGeometry(updates, instChild, source)
  updateSyncedProps(graph, instChild, resolvedText ?? resolve(), kept, source)
  return placement.placed !== source
}

/** Puts the copies in their layers' order; layers of the instance's own go last, in theirs. */
function orderChildren(graph: SceneGraph, parent: SceneNode, copyIds: readonly string[]): void {
  const order = new Map(copyIds.map((id, index) => [id, index]))
  const ranks = new Map(
    parent.childIds.map((id, index) => [id, order.get(id) ?? copyIds.length + index])
  )
  const sorted = parent.childIds.toSorted(
    (left, right) => (ranks.get(left) ?? 0) - (ranks.get(right) ?? 0)
  )
  // Move through the graph so the reorder is reported, as collaboration syncs it.
  sorted.forEach((childId, index) => {
    if (parent.childIds[index] !== childId) graph.insertChildAt(childId, parent.id, index)
  })
}

/**
 * The copy of `compChild` in `instParent`: the one it has, moved here when the layer moved
 * inside the component; one a sync removed, brought back; or a new one, without its layers,
 * which syncing it then builds. Undefined when the copy it has holds `instParent` itself.
 */
function placeCopy(
  graph: SceneGraph,
  context: InstanceSyncContext,
  compParent: SceneNode,
  instParent: SceneNode,
  compChild: SceneNode
): { copy: SceneNode; created: boolean } | undefined {
  const id = copyLayerId(graph, context.scope, compChild)
  const inPlace = graph.getNode(id)
  if (inPlace?.parentId === instParent.id) return { copy: inPlace, created: false }
  const existing = inPlace && heldCopy(graph, context.owner, id)
  if (existing) {
    if (existing.id === instParent.id || graph.isDescendant(instParent.id, existing.id))
      return undefined
    if (!isOwnedSlotContent(graph, existing)) {
      graph.insertChildAt(id, instParent.id, instParent.childIds.length)
      return { copy: existing, created: false }
    }
    // Content of a slot the instance owns stays in it, as a layer of the instance's own, and
    // the layer gets a new copy here.
    adoptLayers(graph, context.owner, [existing])
  }
  const restored = restoreRemovedCopy(graph, context, id, instParent.id)
  if (restored) return { copy: restored, created: false }
  return { copy: createCopy(graph, context, compChild, compParent, instParent), created: true }
}

/** Whether `id` names a copy `context` makes, rather than a layer of the instance's own. */
function isCopyOf(context: InstanceSyncContext, id: string): boolean {
  return parseInstanceLayerId(id)?.owner === context.owner.id
}

/**
 * Brings the copies `instParent` holds of `compParent`'s layers up to date, by their ids:
 * copies of new layers are made, copies of layers moved here are moved in, and copies whose
 * layer is no longer here are left for the sync to remove once every copy is placed. Returns
 * whether constraints placed a copy elsewhere than its layer.
 */
export function syncChildren(
  graph: SceneGraph,
  context: InstanceSyncContext,
  compParent: SceneNode,
  instParent: SceneNode
): boolean {
  // An instance inside its own component would copy the component into itself without end.
  if (isCyclicCopy(graph, compParent, instParent)) return false
  const copyIds: string[] = []
  const placedIds = new Set<string>()
  let constrained = false
  for (const compChild of graph.getChildren(compParent.id)) {
    const placed = placeCopy(graph, context, compParent, instParent, compChild)
    if (!placed) continue
    const { copy, created } = placed
    copyIds.push(copy.id)
    placedIds.add(copy.id)
    context.matched.add(copy.id)
    const match = { compParent, instParent, compChild, instChild: copy }
    if (syncCopy(graph, context, match, ownerProtection(graph, context, copy, compChild)))
      constrained = true
    // A swapped instance shows its own component, which syncs it as one of its instances; the
    // component's frame is the authority on which slot this is, and owned content is not synced.
    const follows =
      !isSwappedIn(context, copy) && !ownsSlotContent(graph, copy, slotPropertyId(compChild))
    const recursed = follows && (compChild.childIds.length > 0 || copy.childIds.length > 0)
    if (recursed) {
      if (syncChildren(graph, context, compChild, copy)) constrained = true
    } else if (created) {
      const contents = contentsOf(graph, context, copy, compChild)
      if (contents) createCopies(graph, contents.context, contents.source, copy)
    }
    if (created) {
      // A new copy takes the values the instances around it assign, and shows its bound paints
      // where it sits. Below one the recursion filled, new copies took theirs as they were
      // made, and copies it moved in keep theirs, edits included.
      if (recursed) {
        applyOwnEnclosingAssignments(graph, copy)
        applyBoundPaintColors(graph, copy)
      } else {
        applyEnclosingAssignments(graph, copy)
        applyBoundPaintColorsIn(graph, copy.id)
      }
    }
  }
  for (const childId of instParent.childIds)
    if (!placedIds.has(childId) && isCopyOf(context, childId)) context.leftovers.add(childId)
  orderChildren(graph, instParent, copyIds)
  // A group fits layers its constraints moved; else it keeps the component's box, as a boolean must.
  if (constrained) fitCopiedGroup(graph, instParent.id)
  return constrained
}

/** Syncs the copies `instance` shows of `component`, removing the ones left over. */
export function syncInstanceChildren(
  graph: SceneGraph,
  scope: CopyScope,
  component: SceneNode,
  instance: SceneNode,
  removals: CopyRemovals
): void {
  const context = createInstanceSyncContext(scope)
  syncChildren(graph, context, component, instance)
  removeLeftoverCopies(graph, context, removals)
}

/**
 * The nearest instance above `copy` that takes its contents from its component, which names
 * every copy below it down to `copy` without a swap in between.
 */
function contentRoot(graph: SceneGraph, copy: SceneNode): SceneNode | undefined {
  if (!copy.parentId) return undefined
  return graph.closest(
    copy.parentId,
    (node) => node.type === 'INSTANCE' && syncsFromComponent(graph, node)
  )
}

/**
 * The layer `copy` copies, counted from `root`, the instance that names it: a layer of that
 * instance's component, or a copy inside one of its nested instances.
 */
function sourceFrom(graph: SceneGraph, root: SceneNode, copy: SceneNode): SceneNode | undefined {
  const path = parseInstanceLayerId(copy.id)?.path
  const { prefix } = instanceScope(root)
  if (!path || path.length <= prefix.length) return undefined
  return componentLayerAt(graph, path.slice(prefix.length))
}

/**
 * Brings one copy, and the copies below it, up to date with the layer it copies, as syncing the
 * instance that names it would. The layer it copies has a shorter path or sits in a component,
 * so syncing shorter paths first brings sources up to date first.
 */
export function syncCopyFromSource(
  graph: SceneGraph,
  copy: SceneNode,
  removals: CopyRemovals
): void {
  const root = contentRoot(graph, copy)
  const scope = root && copyScopeOf(graph, root)
  const source = root && sourceFrom(graph, root, copy)
  const parent = copy.parentId ? graph.getNode(copy.parentId) : undefined
  const sourceParent = source?.parentId ? graph.getNode(source.parentId) : undefined
  if (!scope || !source || !parent || !sourceParent) return
  const context = createInstanceSyncContext(scope)
  const match = { compParent: sourceParent, instParent: parent, compChild: source, instChild: copy }
  syncCopy(graph, context, match, ownerProtection(graph, context, copy, source))
  if (!isSwappedIn(context, copy) && !ownsSlotContent(graph, copy, slotPropertyId(source)))
    syncChildren(graph, context, source, copy)
  removeLeftoverCopies(graph, context, removals)
}
