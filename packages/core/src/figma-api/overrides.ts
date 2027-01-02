import { omit, pickBy, uniq } from 'es-toolkit'
import { isEqual } from 'es-toolkit/predicate'

import type {
  ComponentPropertyReferenceField,
  SceneGraph,
  SceneNode,
  Stroke
} from '@open-pencil/scene-graph'
import {
  claimedPluginData,
  hasLayerOverride,
  instanceLayerId,
  instanceLayerSource,
  instanceMainComponent,
  isInstanceLayerId,
  isOverridableField,
  isSwappedCopy,
  layerOverrideValue,
  overriddenFields,
  overrideClaim,
  overrideTarget,
  recordInstanceOverride,
  type OverridableField
} from '@open-pencil/scene-graph/instances'
import {
  assignmentOverrideField,
  createInstanceOverrideState,
  forEachInstanceOverride,
  overriddenAssignmentId,
  overriddenBindingField,
  setInstanceOverride,
  type OverridePath
} from '@open-pencil/scene-graph/instances/overrides'
import { ownsSlotContent, slotPropertyId } from '@open-pencil/scene-graph/slots'
import { isStrokeSideWeightField, STROKE_LINE_KEYS } from '@open-pencil/scene-graph/strokes'
import { effectBindingTarget, paintBindingTarget } from '@open-pencil/scene-graph/variables'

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
 * The fields Figma desktop 126 lists for an override of each registry field
 * (`@open-pencil/scene-graph/instances`); an empty list is one Figma does not report, such as a
 * layer's own size, size limits, clipping, the layout mode, a swap, or a field Figma refuses to
 * override. Figma spells the top stroke weight `stokeTopWeight`.
 */
const FIGMA_OVERRIDE_FIELDS = {
  // Figma keeps a size as one field, so a changed width or height lists both.
  width: ['height', 'width'],
  height: ['height', 'width'],
  minWidth: [],
  maxWidth: [],
  minHeight: [],
  maxHeight: [],
  // OpenPencil's own, which Figma has no name for.
  relativeWidth: [],
  relativeHeight: [],
  // Unlocking an instance's own aspect ratio; Figma ignores a lock on a layer inside one (live).
  targetAspectRatio: ['targetAspectRatio'],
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
  fontFeatures: [],
  fontVariations: [],
  opticalSizeFromFontSize: [],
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
  textDirection: [],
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
  independentCorners: [],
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
  independentStrokeWeights: [],
  strokeAlign: ['strokeAlign'],
  strokeCap: ['strokeCap'],
  strokeJoin: ['strokeJoin'],
  strokeMiterLimit: ['strokeMiterLimit'],
  dashPattern: ['dashPattern'],
  layoutMode: [],
  layoutDirection: [],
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
  strokesIncludedInLayout: [],
  gridTemplateColumns: ['gridColumnSizes'],
  gridTemplateRows: ['gridRowSizes'],
  gridColumnGap: ['gridColumnGap'],
  gridRowGap: ['gridRowGap'],
  itemReverseZIndex: ['itemReverseZIndex'],
  clipsContent: [],
  layoutGrids: ['layoutGrids'],
  arcData: [],
  pointCount: [],
  starInnerRadius: [],
  layoutGrow: ['layoutGrow'],
  layoutAlignSelf: ['layoutAlign'],
  boundVariables: ['boundVariables'],
  interactions: ['reactions'],
  variableModes: ['explicitVariableModes'],
  fillStyleId: ['fillStyleId'],
  strokeStyleId: ['strokeStyleId'],
  textStyleId: ['textStyleId'],
  effectStyleId: ['effectStyleId'],
  gridStyleId: ['gridStyleId']
} as const satisfies Record<OverridableField, readonly string[]>

/** What Figma lists for a value a nested instance's owner gives one of its component properties. */
const ASSIGNMENT_FIELD_NAMES = ['componentProperties'] as const

/** The names Figma lists for one recorded override field of a layer. */
function figmaNames(field: string, onInstanceItself: boolean): readonly string[] {
  if (isOverridableField(field)) return FIGMA_OVERRIDE_FIELDS[field]
  // An instance's own property values are its own, not overrides (live).
  const claim = overrideClaim(field)
  if (claim?.kind === 'interaction') return FIGMA_OVERRIDE_FIELDS.interactions
  if (claim?.kind === 'plugin-data') return ['pluginData']
  return claim?.kind === 'assignment' && !onInstanceItself ? ASSIGNMENT_FIELD_NAMES : []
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

function figmaFields(
  fields: Iterable<string>,
  skipped: Set<string>,
  onInstanceItself: boolean
): string[] {
  const names = new Set<string>()
  for (const field of fields) {
    if (skipped.has(field)) continue
    for (const name of figmaNames(field, onInstanceItself)) names.add(name)
  }
  return [...names].sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'en'))
}

/** Figma keeps a stroke's weight, alignment, cap, join, and dash on the layer, so a paint differs by its paint alone. */
const paints = (strokes: readonly Stroke[]) =>
  strokes.map((stroke) => omit(stroke, STROKE_LINE_KEYS))

/**
 * The value Figma reads for `field`: a side's weight is the stroke's weight until the sides are
 * set apart, and a property value is the one the layer holds.
 */
function figmaValue(node: SceneNode, field: string): unknown {
  if (isStrokeSideWeightField(field) && !node.independentStrokeWeights) return node.strokeWeight
  const claim = overrideClaim(field)
  if (claim?.kind === 'assignment') return node.componentPropertyAssignments[claim.property]
  if (claim?.kind === 'interaction') return node.interactions.find(({ id }) => id === claim.id)
  if (claim?.kind === 'plugin-data') return layerOverrideValue(node, field)
  return Reflect.get(node, field)
}

/**
 * Whether Figma lists a binding of `field` as `boundVariables`: a paint or an effect carries its
 * bindings, so binding or unbinding one lists the paint or effect alone (desktop 126, live).
 */
const listsAsBinding = (field: string): boolean =>
  paintBindingTarget(field) === null && effectBindingTarget(field) === null

const listedBindings = (node: SceneNode) =>
  pickBy(node.boundVariables, (_, field) => listsAsBinding(field))

function differs(node: SceneNode, source: SceneNode | undefined, field: string): boolean {
  if (!source) return true
  if (field === 'strokes') return !isEqual(paints(node.strokes), paints(source.strokes))
  if (field === 'boundVariables') return !isEqual(listedBindings(node), listedBindings(source))
  return !isEqual(figmaValue(node, field), figmaValue(source, field))
}

/**
 * What the layer's binding claims keep listed whatever the values: `boundVariables` while any
 * binding Figma lists as one is claimed, even the component's own, and a field unbound in the
 * instance, which keeps the value its variable gave it; a paint or an effect bound or unbound
 * lists its paint list or `effects` instead (desktop 126, live).
 */
function claimedBindingFields(recorded: ReadonlySet<string>, node: SceneNode): Set<string> {
  const listed = new Set<string>()
  for (const field of recorded) {
    const binding = overriddenBindingField(field)
    if (binding === null) continue
    const paint = paintBindingTarget(binding)
    if (paint) listed.add(paint.list)
    else if (effectBindingTarget(binding)) listed.add('effects')
    else {
      listed.add('boundVariables')
      if (!node.boundVariables[binding] && recorded.has(binding)) listed.add(binding)
    }
  }
  return listed
}

/**
 * The fields recorded as edited on a node that still differ from its component layer, the one it
 * copies or, for an instance that is no copy, such as the instance itself or one placed in its
 * slot, its component. Its outermost instance records them, even when that is above the instance
 * listed. Figma lists a field as overridden only while it differs, but for what binding claims
 * keep listed.
 */
function editedFields(graph: SceneGraph, node: SceneNode, root: SceneNode): string[] {
  const ownInstance = node.type === 'INSTANCE' && !isInstanceLayerId(node.id)
  const source =
    node.id === root.id || ownInstance
      ? graph.getNode(node.componentId ?? '')
      : instanceLayerSource(graph, node)
  const recorded = overriddenFields(graph, node)
  const claimed = claimedBindingFields(recorded, node)
  const fields = [...recorded, ...claimed]
  // The instance's own size counts once it differs, as a layer that grows it makes it.
  if (node.id === root.id) fields.push('width', 'height')
  return uniq(fields).filter((field) => claimed.has(field) || differs(node, source, field))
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
    const overriddenFields = figmaFields(
      editedFields(graph, node, root),
      skipped,
      node.id === root.id
    )
    if (overriddenFields.length > 0) result.push({ id: node.id, overriddenFields })
    if (ownsSlotContent(graph, node)) return
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(root)
  return result
}

/**
 * What a reset of `root` reaches: the root and every layer below it but those in a slot an
 * instance owns. That content is the instance's own, so a reset neither walks out of it nor into
 * it (Figma, 2026-12-18).
 */
interface ResetScope {
  root: SceneNode
  layers: ReadonlySet<string>
  /** The instances among `layers`, outermost first. */
  instances: readonly SceneNode[]
  /** The instances around the root up to slot content an instance owns, nearest first. */
  above: readonly SceneNode[]
  /** Whether the root is placed straight in such content, so it copies its own component alone. */
  placed: boolean
}

function resetScope(graph: SceneGraph, root: SceneNode): ResetScope {
  const layers = new Set<string>()
  const instances: SceneNode[] = []
  const visit = (node: SceneNode) => {
    layers.add(node.id)
    if (node.type === 'INSTANCE') instances.push(node)
    if (ownsSlotContent(graph, node)) return
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(root)
  const above: SceneNode[] = []
  const slot = root.parentId
    ? graph.closest(root.parentId, (node) => {
        if (node.type === 'INSTANCE') above.push(node)
        return ownsSlotContent(graph, node)
      })
    : undefined
  return { root, layers, instances, above, placed: !!slot && above.length === 0 }
}

/** Whether a property value the reset leaves in place gives `node` its `field`. */
function drivenByKeptProperty(
  graph: SceneGraph,
  scope: ResetScope,
  node: SceneNode,
  field: string
): boolean {
  return node.componentPropertyReferences.some((reference) => {
    if (!PROPERTY_FIELDS[reference.field].includes(field) || !node.parentId) return false
    const holder = graph.closest(
      node.parentId,
      ({ type, componentPropertyAssignments }) =>
        type === 'INSTANCE' && Object.hasOwn(componentPropertyAssignments, reference.propertyId)
    )
    if (!holder) return false
    // An instance's own values are its own. One set on a nested instance is an override of it,
    // which goes when the reset reaches that instance.
    if (overrideTarget(graph, holder)?.path.length === 0) return true
    const assignment = assignmentOverrideField(reference.propertyId)
    return !scope.layers.has(holder.id) && hasLayerOverride(graph, holder, assignment)
  })
}

/**
 * Puts back the swaps made by hand in the scope, outermost first. The swap operation carries the
 * slot content a copy owns to the slots of the same names. A swap stays when a kept property
 * value made it, or when the copy is slot content, whose component is its own.
 */
function undoSwaps(graph: SceneGraph, scope: ResetScope): void {
  for (const instance of scope.instances) {
    if (graph.getNode(instance.id) !== instance || !isSwappedCopy(graph, instance)) continue
    if (instance === scope.root && scope.placed) continue
    if (drivenByKeptProperty(graph, scope, instance, 'componentId')) continue
    const layer = instanceLayerSource(graph, instance)
    const component = layer && instanceMainComponent(graph, layer)
    if (component) graph.swapInstanceComponent(instance.id, component.id)
  }
}

/** The properties of `instance` that hold slot content it owns, which a reset leaves alone. */
function ownedSlotProperties(graph: SceneGraph, instance: SceneNode): Set<string> {
  const owned = new Set<string>()
  const visit = (node: SceneNode) => {
    const propertyId = slotPropertyId(node)
    if (propertyId && ownsSlotContent(graph, node)) owned.add(propertyId)
    else if (node.type !== 'INSTANCE') graph.getChildren(node.id).forEach(visit)
  }
  graph.getChildren(instance.id).forEach(visit)
  return owned
}

/** Whether the override at `path` of `owner` is of a layer the reset reaches, or one it held. */
function reaches(
  graph: SceneGraph,
  scope: ResetScope,
  owner: SceneNode,
  path: OverridePath
): boolean {
  for (let length = path.length; length > 0; length--) {
    const node = graph.getNode(instanceLayerId(owner.id, path.slice(0, length)))
    if (node) return scope.layers.has(node.id)
  }
  return scope.layers.has(owner.id)
}

/**
 * Clears what `owner` overrides in the scope, but for what kept property values set, the swap of
 * an instance that is slot content itself, and the slots nested instances own.
 */
function clearEdits(graph: SceneGraph, scope: ResetScope, owner: SceneNode): void {
  const state = createInstanceOverrideState()
  const keeps = (path: OverridePath, field: string): boolean => {
    if (!reaches(graph, scope, owner, path)) return true
    const node = path.length > 0 && graph.getNode(instanceLayerId(owner.id, path))
    if (!node) return false
    if (node === scope.root && scope.placed && field === 'componentId') return true
    const propertyId = overriddenAssignmentId(field)
    return propertyId === undefined
      ? drivenByKeptProperty(graph, scope, node, field)
      : ownedSlotProperties(graph, node).has(propertyId)
  }
  forEachInstanceOverride(owner.instanceOverrides, (path, field, value) => {
    if (keeps(path, field)) setInstanceOverride(state, path, field, value)
    else if (overrideClaim(field)?.kind === 'plugin-data')
      restorePluginData(graph, owner, path, field)
  })
  graph.updateNode(owner.id, { instanceOverrides: state })
}

/** Gives a layer its component's value for a plugin-data entry it no longer overrides. */
function restorePluginData(
  graph: SceneGraph,
  owner: SceneNode,
  path: OverridePath,
  field: string
): void {
  const inside = path.length > 0
  const layer = inside ? graph.getNode(instanceLayerId(owner.id, path)) : owner
  if (!layer) return
  const source = inside ? instanceLayerSource(graph, layer) : instanceMainComponent(graph, layer)
  if (!source) return
  const restored = new Map([[field, layerOverrideValue(source, field)]])
  graph.updateNode(layer.id, { pluginData: claimedPluginData(layer.pluginData, restored) })
}

/** Gives a nested instance its component layer's property values for those it no longer overrides. */
function restoreAssignments(graph: SceneGraph, instance: SceneNode): void {
  const layer = instanceLayerSource(graph, instance)
  if (!layer) return
  const assignments = { ...layer.componentPropertyAssignments }
  for (const [propertyId, value] of Object.entries(instance.componentPropertyAssignments))
    if (hasLayerOverride(graph, instance, assignmentOverrideField(propertyId)))
      assignments[propertyId] = value
  if (!isEqual(assignments, instance.componentPropertyAssignments))
    graph.updateNode(instance.id, { componentPropertyAssignments: assignments })
}

/**
 * Figma's `resetOverrides`: the instance and every instance inside it go back to their
 * components, keeping the values their component properties set. A swap goes back too, at
 * whatever level it is reset, unless a property the instance holding it assigns made it.
 */
export function resetInstanceOverrides(graph: SceneGraph, root: SceneNode): void {
  undoSwaps(graph, resetScope(graph, root))
  // Read again: putting a swap back builds the layers of the component it goes back to.
  const scope = resetScope(graph, root)
  const owner = overrideTarget(graph, root)?.owner
  if (owner) clearEdits(graph, scope, owner)
  const copies = scope.instances.filter((instance) => isInstanceLayerId(instance.id))
  for (const instance of copies)
    if (instance !== root || !scope.placed) restoreAssignments(graph, instance)
  // The outermost instance passes its component's content down to the ones inside it, up to a
  // swap that stays, which takes its content from the component it shows.
  const [outermost, ...inner] = [...scope.above.toReversed(), ...scope.instances]
  graph.syncInstance(outermost.id)
  for (const instance of inner)
    if (graph.getNode(instance.id) === instance && isSwappedCopy(graph, instance))
      graph.syncInstance(instance.id)
  for (const instance of scope.instances) {
    // An instance shown by a property, or placed in slot content, is named after its component.
    const named =
      instance === root
        ? scope.placed
        : isSwappedCopy(graph, instance) &&
          drivenByKeptProperty(graph, scope, instance, 'componentId')
    const shown = named && instanceMainComponent(graph, instance)
    if (!shown || instance.name === shown.name) continue
    graph.updateNode(instance.id, { name: shown.name })
    if (hasLayerOverride(graph, instance, 'name'))
      recordInstanceOverride(graph, instance.id, ['name'])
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
