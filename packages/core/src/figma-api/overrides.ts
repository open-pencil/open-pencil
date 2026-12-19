import { omit, pickBy, uniq } from 'es-toolkit'
import { isEqual } from 'es-toolkit/predicate'

import type {
  ComponentPropertyReferenceField,
  SceneGraph,
  SceneNode,
  Stroke
} from '@open-pencil/scene-graph'
import {
  findInstanceAncestor,
  instanceLayerId,
  instanceLayerSource,
  isInstanceLayerId,
  isOverridableField,
  overrideClaim,
  overriddenFields,
  overrideTarget,
  pathStartsWith,
  type OverridableField
} from '@open-pencil/scene-graph/instances'
import {
  createInstanceOverrideState,
  forEachInstanceOverride,
  overriddenBindingField,
  setInstanceOverride,
  type InstanceOverrideState,
  type OverridePath
} from '@open-pencil/scene-graph/instances/overrides'
import { STROKE_LINE_KEYS } from '@open-pencil/scene-graph/strokes'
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
  gridTemplateColumns: [],
  gridTemplateRows: [],
  gridColumnGap: ['gridColumnGap'],
  gridRowGap: ['gridRowGap'],
  itemReverseZIndex: ['itemReverseZIndex'],
  gridPosition: [],
  clipsContent: [],
  layoutGrids: ['layoutGrids'],
  arcData: [],
  pointCount: [],
  starInnerRadius: [],
  layoutGrow: ['layoutGrow'],
  layoutAlignSelf: ['layoutAlign'],
  boundVariables: ['boundVariables'],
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

const SIDE_WEIGHTS: ReadonlySet<string> = new Set([
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight'
])

/**
 * The value Figma reads for `field`: a side's weight is the stroke's weight until the sides are
 * set apart, and a property value is the one the layer holds.
 */
function figmaValue(node: SceneNode, field: string): unknown {
  if (SIDE_WEIGHTS.has(field) && !node.independentStrokeWeights) return node.strokeWeight
  const claim = overrideClaim(field)
  if (claim?.kind === 'assignment') return node.componentPropertyAssignments[claim.property]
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
 * size but the instance's.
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
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(root)
  return result
}

/**
 * Clears what `owner` overrides at `prefix` and below but what component properties set, which
 * Figma keeps on reset. A swap of the instance at `prefix` itself is its owner's, not its own.
 */
function withoutEdits(
  graph: SceneGraph,
  owner: SceneNode,
  prefix: OverridePath
): InstanceOverrideState {
  const state = createInstanceOverrideState()
  forEachInstanceOverride(owner.instanceOverrides, (path, field, value) => {
    const kept =
      !pathStartsWith(path, prefix) ||
      (path.length === prefix.length && prefix.length > 0 && field === 'componentId') ||
      (path.length > 0 &&
        propertyFields(graph.getNode(instanceLayerId(owner.id, path)) ?? owner).has(field))
    if (kept) setInstanceOverride(state, path, field, value)
  })
  return state
}

/**
 * Figma's `resetOverrides`: the instance and every instance inside it go back to their
 * components, keeping the values their component properties set.
 */
function resetInstanceOverrides(graph: SceneGraph, root: SceneNode): void {
  const target = overrideTarget(graph, root)
  if (target)
    graph.updateNode(target.owner.id, {
      instanceOverrides: withoutEdits(graph, target.owner, target.path)
    })
  // Instances inside it of their own, such as ones placed in its slots, record their own.
  const visit = (node: SceneNode) => {
    for (const child of graph.getChildren(node.id)) {
      if (child.type === 'INSTANCE' && !isInstanceLayerId(child.id))
        graph.updateNode(child.id, { instanceOverrides: withoutEdits(graph, child, []) })
      visit(child)
    }
  }
  visit(root)
  // The outermost instance passes its component's content down to the ones inside it.
  let outermost = root
  for (
    let parent = root.parentId ? findInstanceAncestor(graph, root.parentId) : undefined;
    parent;
  ) {
    outermost = parent
    parent = parent.parentId ? findInstanceAncestor(graph, parent.parentId) : undefined
  }
  graph.syncInstance(outermost.id)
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
