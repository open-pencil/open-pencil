import { omit, uniq } from 'es-toolkit'
import { isEqual } from 'es-toolkit/predicate'

import type {
  ComponentPropertyReferenceField,
  SceneGraph,
  SceneNode,
  Stroke
} from '@open-pencil/scene-graph'
import {
  applyComponentPropertyValue,
  componentPropertyDefinitions
} from '@open-pencil/scene-graph/components'
import { findInstanceAncestor, instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { overriddenAssignmentId } from '@open-pencil/scene-graph/instances/overrides'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { appendAll } from '@open-pencil/std/arrays'

import { graphOf } from '#core/figma-api/graph'

import { assertProxyEditable, raw } from './accessors/utils'
import type { NodeProxyInternals, ProxyThis } from './accessors/utils'
import { flushPendingLayout } from './pending-layout'

/** One layer of an instance and the fields an edit changed on it, as Figma's `overrides`. */
export interface FigmaInstanceOverride {
  id: string
  overriddenFields: string[]
}

/**
 * The fields Figma desktop 126 lists for an override of each of ours. Unlisted fields are ones
 * Figma does not report: a layer's own size, size limits, clipping, the layout mode, a swap.
 * Figma spells the top stroke weight `stokeTopWeight`.
 */
const FIGMA_OVERRIDE_FIELDS: Readonly<Partial<Record<string, readonly string[]>>> = {
  // Figma keeps a size as one field, so a changed width or height lists both.
  width: ['height', 'width'],
  height: ['height', 'width'],
  name: ['name'],
  visible: ['visible'],
  locked: ['locked'],
  text: ['characters', 'styledTextSegments'],
  styleRuns: ['styledTextSegments'],
  textParagraphs: ['styledTextSegments'],
  listSpacing: ['styledTextSegments'],
  fontSize: ['fontSize'],
  fontFamily: ['fontName'],
  fontWeight: ['fontName'],
  italic: ['fontName'],
  fontStyle: ['fontName'],
  letterSpacing: ['letterSpacing'],
  lineHeight: ['lineHeight'],
  textCase: ['textCase'],
  textDecoration: ['textDecoration'],
  textDecorationStyle: ['textDecorationStyle'],
  textDecorationThickness: ['textDecorationThickness'],
  textUnderlineOffset: ['textDecorationOffset'],
  textDecorationFills: ['textDecorationColor'],
  textDecorationSkipInk: ['textDecorationSkipInk'],
  textAlignHorizontal: ['textAlignHorizontal'],
  textAlignVertical: ['textAlignVertical'],
  textAutoResize: ['textAutoResize'],
  textTruncation: ['textTruncation'],
  maxLines: ['maxLines'],
  leadingTrim: ['leadingTrim'],
  paragraphSpacing: ['paragraphSpacing'],
  paragraphIndent: ['paragraphIndent'],
  hangingList: ['hangingList'],
  fills: ['fills'],
  strokes: ['strokes'],
  effects: ['effects'],
  opacity: ['opacity'],
  blendMode: ['blendMode'],
  cornerRadius: [
    'bottomLeftRadius',
    'bottomRightRadius',
    'cornerRadius',
    'topLeftRadius',
    'topRightRadius'
  ],
  topLeftRadius: ['topLeftRadius'],
  topRightRadius: ['topRightRadius'],
  bottomRightRadius: ['bottomRightRadius'],
  bottomLeftRadius: ['bottomLeftRadius'],
  cornerSmoothing: ['cornerSmoothing'],
  strokeWeight: [
    'strokeBottomWeight',
    'strokeLeftWeight',
    'strokeRightWeight',
    'stokeTopWeight',
    'strokeWeight'
  ],
  borderTopWeight: ['stokeTopWeight'],
  borderRightWeight: ['strokeRightWeight'],
  borderBottomWeight: ['strokeBottomWeight'],
  borderLeftWeight: ['strokeLeftWeight'],
  strokeAlign: ['strokeAlign'],
  strokeCap: ['strokeCap'],
  strokeJoin: ['strokeJoin'],
  strokeMiterLimit: ['strokeMiterLimit'],
  dashPattern: ['dashPattern'],
  layoutWrap: ['layoutWrap'],
  primaryAxisAlign: ['primaryAxisAlignItems'],
  counterAxisAlign: ['counterAxisAlignItems'],
  primaryAxisSizing: ['primaryAxisSizingMode'],
  counterAxisSizing: ['counterAxisSizingMode'],
  itemSpacing: ['itemSpacing'],
  counterAxisSpacing: ['counterAxisSpacing'],
  paddingTop: ['paddingTop'],
  paddingRight: ['paddingRight'],
  paddingBottom: ['paddingBottom'],
  paddingLeft: ['paddingLeft'],
  gridColumnGap: ['gridColumnGap'],
  gridRowGap: ['gridRowGap'],
  itemReverseZIndex: ['itemReverseZIndex'],
  layoutGrids: ['layoutGrids'],
  layoutGrow: ['layoutGrow'],
  layoutAlignSelf: ['layoutAlign'],
  boundVariables: ['boundVariables'],
  variableModes: ['explicitVariableModes'],
  fillStyleId: ['fillStyleId'],
  strokeStyleId: ['strokeStyleId'],
  textStyleId: ['textStyleId'],
  effectStyleId: ['effectStyleId'],
  gridStyleId: ['gridStyleId']
}

/** Fields a component property sets on a layer, which Figma reports as the property's, not an override. */
const PROPERTY_FIELDS: Record<ComponentPropertyReferenceField, readonly string[]> = {
  TEXT: ['text', 'styleRuns', 'textParagraphs'],
  VISIBLE: ['visible'],
  INSTANCE_SWAP: ['componentId', 'name'],
  SLOT_CONTENT: []
}

function propertyFields(node: SceneNode): Set<string> {
  return new Set(node.componentPropertyReferences.flatMap(({ field }) => PROPERTY_FIELDS[field]))
}

/**
 * Figma sorts the names as English does, ignoring case, and as spelled right, so its misspelled
 * top weight sorts as `strokeTop…`.
 */
const sortKey = (name: string) => (name === 'stokeTopWeight' ? 'strokeTopWeight' : name)

function figmaFields(fields: Iterable<string>, skipped: Set<string>): string[] {
  const names = new Set<string>()
  for (const field of fields) {
    if (skipped.has(field)) continue
    for (const name of FIGMA_OVERRIDE_FIELDS[field] ?? []) names.add(name)
  }
  return [...names].sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'en'))
}

/**
 * The layer of the component a node copies, which its overrides are measured against. A nested
 * instance links to the component's instance it copies, until a swap points it at a component;
 * the enclosing instance then keeps the layer it copied.
 */
function componentLayer(graph: SceneGraph, node: SceneNode, owner: SceneNode | undefined) {
  const linked = node.componentId ? graph.getNode(node.componentId) : undefined
  if (node.type !== 'INSTANCE' || linked?.type === 'INSTANCE') return linked
  const source = owner?.instanceOverrides.descendants.get(node.id)?.get('sourceComponentId')
  return typeof source === 'string' ? graph.getNode(source) : undefined
}

/** Figma keeps stroke weight and alignment on the layer, so a paint differs by its colour alone. */
const paints = (strokes: readonly Stroke[]) =>
  strokes.map((stroke) => omit(stroke, ['weight', 'align']))

function differs(node: SceneNode, source: SceneNode | undefined, field: string): boolean {
  if (!source) return true
  if (field === 'strokes') return !isEqual(paints(node.strokes), paints(source.strokes))
  return !isEqual(Reflect.get(node, field), Reflect.get(source, field))
}

/**
 * The fields recorded as edited on a node that still differ from its component layer: an edit
 * kept in an instance above it up to the root, nearest first, as a swap keeps a template's
 * override on the copy, and one kept on the node itself if it is an instance. Figma lists a
 * field as overridden only while it differs.
 */
function editedFields(graph: SceneGraph, node: SceneNode, root: SceneNode): string[] {
  const owner =
    node.id === root.id || !node.parentId ? undefined : findInstanceAncestor(graph, node.parentId)
  const source =
    node.id === root.id ? graph.getNode(root.componentId ?? '') : componentLayer(graph, node, owner)
  const fields = [...(node.type === 'INSTANCE' ? node.instanceOverrides.self.keys() : [])]
  if (owner)
    graph.closest(owner.id, (above) => {
      if (above.type === 'INSTANCE')
        appendAll(fields, above.instanceOverrides.descendants.get(node.id)?.keys() ?? [])
      return above.id === root.id
    })
  // The instance's own size counts once it differs, as a layer that grows it makes it.
  if (node.id === root.id) fields.push('width', 'height')
  return uniq(fields).filter((field) => differs(node, source, field))
}

/**
 * Figma's `overrides`: each layer of the instance, itself first and then in layer order, with
 * the fields edited on it, including those inside nested instances. Figma lists no layer's own
 * size but the instance's, and nothing in a slot an instance owns, whose content is its own.
 */
export function instanceOverrides(graph: SceneGraph, root: SceneNode): FigmaInstanceOverride[] {
  const result: FigmaInstanceOverride[] = []
  const visit = (node: SceneNode) => {
    const skipped = propertyFields(node)
    if (node.id !== root.id) skipped.add('width').add('height')
    const overriddenFields = figmaFields(editedFields(graph, node, root), skipped)
    if (overriddenFields.length > 0) result.push({ id: node.id, overriddenFields })
    if (ownsSlotContent(graph, node)) return
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(root)
  return result
}

/**
 * What a reset of `root` reaches. Slot content is the instance's own, so the reset neither
 * walks out of it nor into it (Figma, 2026-12-18): `layers` are the root and every layer below
 * it but those in a slot an instance owns, `above` the instances around the root up to such a
 * slot, nearest first, and `inside` the instances among `layers`, outermost first.
 */
interface ResetScope {
  layers: Set<string>
  above: SceneNode[]
  inside: SceneNode[]
  /** Whether the root sits in a slot an instance owns. */
  inSlot: boolean
}

function resetScope(graph: SceneGraph, root: SceneNode): ResetScope {
  const scope: ResetScope = { layers: new Set(), above: [], inside: [], inSlot: false }
  if (root.parentId)
    graph.closest(root.parentId, (node) => {
      if (node.type === 'INSTANCE') scope.above.push(node)
      else scope.inSlot = ownsSlotContent(graph, node)
      return scope.inSlot
    })
  const visit = (node: SceneNode) => {
    scope.layers.add(node.id)
    if (node.type === 'INSTANCE') scope.inside.push(node)
    if (ownsSlotContent(graph, node)) return
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(root)
  return scope
}

/** A component property value a reset puts back, applied once the reset's edits are cleared. */
type RestoredValue = () => void

/**
 * Puts back the component property values that instances above set on instances in the scope,
 * as Figma does: such a value is an override of the nested instance. A value the instance set
 * itself as the outermost one is its own and stays. Returns the values to apply again, so a swap
 * they make shows its component; they wait until the edits are cleared, since a swap can move an
 * edit onto a layer of the new component.
 */
function resetNestedAssignments(graph: SceneGraph, scope: ResetScope, holders: SceneNode[]) {
  const restored: RestoredValue[] = []
  for (const instance of scope.inside) {
    const assignments = { ...instance.componentPropertyAssignments }
    const changed = new Set<string>()
    for (const holder of holders) {
      for (const field of holder.instanceOverrides.descendants.get(instance.id)?.keys() ?? []) {
        const propertyId = overriddenAssignmentId(field)
        if (propertyId === undefined) continue
        const layer = componentLayer(graph, instance, holder)
        const value = layer?.componentPropertyAssignments[propertyId]
        if (value === undefined) Reflect.deleteProperty(assignments, propertyId)
        else assignments[propertyId] = value
        changed.add(propertyId)
      }
    }
    if (changed.size === 0) continue
    graph.updateNode(instance.id, { componentPropertyAssignments: assignments })
    for (const definition of componentPropertyDefinitions(graph, instance)) {
      if (changed.has(definition.id) && Object.hasOwn(assignments, definition.id))
        restored.push(() =>
          applyComponentPropertyValue(graph, instance.id, definition, assignments[definition.id])
        )
    }
  }
  return restored
}

/**
 * The fields of a layer's override that a reset keeps: the layer a copy was made from, which
 * names it rather than edits it, and the values a property its holder still assigns gives it.
 */
function keptFields(graph: SceneGraph, holder: SceneNode, nodeId: string) {
  const node = graph.getNode(nodeId)
  const kept = new Set(['sourceComponentId'])
  for (const { field, propertyId } of node?.componentPropertyReferences ?? []) {
    if (Object.hasOwn(holder.componentPropertyAssignments, propertyId))
      for (const name of PROPERTY_FIELDS[field]) kept.add(name)
  }
  return kept
}

/** A swap the reset undoes: the copy and the component layer it goes back to. */
interface UndoneSwap {
  node: SceneNode
  layerId: unknown
}

/**
 * Clears what each holder recorded for the scope's layers, but what `keptFields` keeps. Returns
 * the swaps it drops, whose copies show another component until they are linked back, and the
 * copies whose swap a property keeps.
 */
function clearScopeOverrides(graph: SceneGraph, scope: ResetScope, holders: SceneNode[]) {
  const undone: UndoneSwap[] = []
  const keptSwaps = new Set<string>()
  for (const holder of holders) {
    const own = scope.layers.has(holder.id)
    const descendants = new Map<string, Map<string, unknown>>()
    for (const [nodeId, fields] of holder.instanceOverrides.descendants) {
      if (!scope.layers.has(nodeId)) {
        descendants.set(nodeId, fields)
        continue
      }
      const kept = keptFields(graph, holder, nodeId)
      const retained = new Map([...fields].filter(([field]) => kept.has(field)))
      const node = graph.getNode(nodeId)
      if (retained.has('componentId')) keptSwaps.add(nodeId)
      else if (node && fields.has('componentId'))
        undone.push({ node, layerId: fields.get('sourceComponentId') })
      if (retained.size > 0) descendants.set(nodeId, retained)
    }
    const self = own ? new Map<string, unknown>() : holder.instanceOverrides.self
    graph.updateNode(holder.id, { instanceOverrides: { self, descendants } })
  }
  return { undone, keptSwaps }
}

/**
 * Figma's `resetOverrides`: the instance and every instance inside it go back to their
 * components, keeping the values their component properties set. A swap goes back too, at
 * whatever level it is reset, unless a property the instance holding it assigns made it.
 */
function resetInstanceOverrides(graph: SceneGraph, root: SceneNode): void {
  let scope = resetScope(graph, root)
  const holders = [...scope.above, ...scope.inside]
  const restored = resetNestedAssignments(graph, scope, holders)
  let { undone, keptSwaps } = clearScopeOverrides(graph, scope, holders)
  for (const apply of restored) apply()
  // An undone swap goes back through the swap operation, which carries the slot content the copy
  // owns to the restored component's slots of the same names. The swap records itself as an
  // override, which a second pass over the layers it built clears again.
  const swappedBack = undone.filter(({ node, layerId }) => {
    const layer = typeof layerId === 'string' ? graph.getNode(layerId) : undefined
    const component = layer && instanceMainComponent(graph, layer)
    if (component) graph.swapInstanceComponent(node.id, component.id)
    return !!component
  })
  if (swappedBack.length > 0) {
    scope = resetScope(graph, root)
    ;({ undone, keptSwaps } = clearScopeOverrides(graph, scope, [...scope.above, ...scope.inside]))
  }
  // The copy links to the component layer it copies again, as it did before the swap.
  for (const { node, layerId } of undone) {
    if (typeof layerId === 'string' && graph.getNode(layerId))
      graph.updateNode(node.id, { componentId: layerId })
  }
  // An instance placed in slot content an instance owns copies its own main component, not the
  // default content it may have started from, so it goes back to that component and its name. A
  // copy another instance in the slot manages keeps the layer it copies.
  const main = instanceMainComponent(graph, root)
  const placed = scope.inSlot && scope.above.length === 0
  if (placed && main && (root.componentId !== main.id || root.name !== main.name))
    graph.updateNode(root.id, { componentId: main.id, name: main.name })
  // The outermost instance passes its component's content down to the ones inside it, up to a
  // swap that stays, a property's or one around the root, which takes its content from the
  // component it shows.
  const swapStays = (node: SceneNode) =>
    keptSwaps.has(node.id) ||
    scope.above.some((holder) =>
      holder.instanceOverrides.descendants.get(node.id)?.has('componentId')
    )
  let outermost = root
  for (const holder of scope.above) {
    if (swapStays(outermost)) break
    outermost = holder
  }
  graph.syncInstance(outermost.id)
  for (const instance of scope.inside) {
    if (!keptSwaps.has(instance.id)) continue
    if (instance.id !== outermost.id) graph.syncInstance(instance.id)
    // The property's swap names the copy after the component it shows.
    const shown = instanceMainComponent(graph, instance)
    if (shown && instance.name !== shown.name) graph.updateNode(instance.id, { name: shown.name })
  }
}

/**
 * Figma's `InstanceNode` members for overrides: the list, and `removeOverrides` with its
 * deprecated name `resetOverrides`, which do the same. Installed on instance proxies alone, as
 * Figma has them on no other node.
 */
export function installInstanceOverrideAccessors(
  target: object,
  internals: NodeProxyInternals,
  type: SceneNode['type']
): void {
  if (type !== 'INSTANCE') return
  // A proxy a script kept from before the instance was detached checks that it still is one.
  const instance = (target: ProxyThis, method: string): SceneNode => {
    const node = raw(target, internals)
    if (node.type !== 'INSTANCE') throw new TypeError(`${method}() can only be called on instances`)
    return node
  }
  const removal = (method: string) => ({
    value(this: ProxyThis) {
      const node = instance(this, method)
      assertProxyEditable(this, internals)
      resetInstanceOverrides(graphOf(this), node)
    }
  })
  Object.defineProperties(target, {
    overrides: {
      get(this: ProxyThis): FigmaInstanceOverride[] | undefined {
        const node = raw(this, internals)
        if (node.type !== 'INSTANCE') return undefined
        // Figma lists the size its layout gives the instance.
        flushPendingLayout(graphOf(this))
        return instanceOverrides(graphOf(this), node)
      }
    },
    resetOverrides: removal('resetOverrides'),
    removeOverrides: removal('removeOverrides')
  })
}
