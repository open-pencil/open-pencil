import { union } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { Effect as KiwiEffect, NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode, VectorNetwork } from '@open-pencil/scene-graph'
import { scaleGeometryPaths } from '@open-pencil/scene-graph/copy'
import { isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import {
  copyLayerId,
  instanceLayerSource,
  instanceScope,
  isInstanceLayerId,
  parseInstanceLayerId,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import {
  assignmentOverrideField,
  bindingOverrideField,
  interactionOverrideField,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { SHAPE_ADDRESS } from '@open-pencil/scene-graph/motion'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { EFFECT_BINDING_PROPERTIES, effectBindingField } from '@open-pencil/scene-graph/variables'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'

import { nodeChangeToLayer } from '../node-change'
import { readGeneratedFrame } from '../node-change/generated/codecs'
import type { SavedGrid } from '../node-change/grid/read'
import { isLinkChange } from '../node-change/interactions/merge'
import { readInteractionChange, savedInteractions } from '../node-change/interactions/read'
import { modeledEffectIndexes } from '../node-change/paint'
import { numericVariableBindingScales } from '../node-change/variable/bindings'
import { effectBindingScales, effectVariableBinding } from '../node-change/variable/effects'
import { variableModeLayer } from '../node-change/variable/maps'
import {
  recordVariableBindingClaims,
  occurrenceAssignmentScales,
  occurrenceScale
} from './bindings/variables'
import { OVERRIDE_FIELDS, type OverrideField, type RawOverrideField } from './fields'
import { completeGeneratedCopies } from './generated-frames'
import { resolveOccurrencePath } from './interpret'
import type { InstanceOccurrence } from './occurrence/types'
import type { SourceChild } from './source-children'
import { isClearedStyle } from './style/cleared'
import { symbolDataOf } from './types'

function occurrenceMetadata(current: InstanceOccurrence, converted: Partial<SceneNode>) {
  const metadata = createDefaultSourceMetadata()
  // Figma's own sibling key, so re-export keeps the order Figma saved.
  metadata.orderKey = current.properties.parentIndex?.position ?? null
  metadata.fig.layout = converted.source?.fig.layout ?? null
  metadata.fig.uniformScaleFactor = symbolDataOf(current.properties)?.uniformScaleFactor ?? null
  return metadata
}

/**
 * Fields a layer keeps its own: its children, and state written in place, such as its source
 * metadata and its override maps.
 */
const OWN_FIELDS = new Set(['childIds', 'source', 'instanceOverrides'])

/** Maps and sets are written in place, so values holding them are never shared. */
function holdsCollections(value: unknown): boolean {
  if (value instanceof Map || value instanceof Set) return true
  if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value)) return false
  return Object.values(value).some(holdsCollections)
}

/**
 * Component layer values already found free of maps and sets. Every copy of a layer is compared
 * with the same component layer, so its values are walked once rather than once per copy.
 */
const shareable = new WeakSet<object>()

/** Whether a value equal to `original` may be replaced by it. */
function isShareable(original: object): boolean {
  if (shareable.has(original)) return true
  if (holdsCollections(original)) return false
  shareable.add(original)
  return true
}

/**
 * A layer inside an instance holds what its component's layer holds unless an override changed
 * it. Each equal value is the component layer's own object rather than a copy, so a design kit's
 * many instances do not each repeat their components' paints, glyphs, and defaults. Values are
 * replaced, never written into, once loaded; loading writes only into fields a layer keeps.
 */
function shareUnchanged(node: SceneNode, source: SceneNode): void {
  for (const field of Object.keys(node)) {
    if (OWN_FIELDS.has(field)) continue
    const value: unknown = Reflect.get(node, field)
    if (value === null || typeof value !== 'object') continue
    const original: unknown = Reflect.get(source, field)
    if (value === original || original === null || typeof original !== 'object') continue
    // Most of a layer's lists are empty, and two empty lists need no deep comparison.
    const bothEmpty =
      Array.isArray(value) && Array.isArray(original) && value.length + original.length === 0
    // An equal value holds a map or set exactly where the component layer's does.
    if (!bothEmpty && (!isEqual(value, original) || !isShareable(original))) continue
    Reflect.set(node, field, original)
  }
  // The layer's source metadata is its own, but the layout Figma saved for it is replaced whole,
  // never written into, and nearly always the component layer's.
  const layout = node.source.fig.layout
  const originalLayout = source.source.fig.layout
  if (layout && layout !== originalLayout && isEqual(layout, originalLayout))
    node.source.fig.layout = originalLayout
}

export interface MaterializedInstance {
  root: SceneNode
  /** Occurrence object identity distinguishes repeated uses of a source node. */
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
}

/**
 * Materialize an interpreted tree. Population, sync and layout are the caller's to run.
 * Component IDs must refer to existing COMPONENT nodes in the destination graph.
 * Occurrence provenance stays in the returned map, not in fabricated FIG metadata.
 */
/** Outlines inherited from a component are drawn at its size; scale them to the instance's. */
function scaleInheritedOutlines(
  converted: Partial<SceneNode>,
  occurrence: InstanceOccurrence
): void {
  const scale = occurrence.inheritedOutlineScale
  if (!scale) return
  if (converted.fillGeometry) {
    converted.fillGeometry = scaleGeometryPaths(converted.fillGeometry, scale.fill.x, scale.fill.y)
  }
  if (converted.strokeGeometry) {
    converted.strokeGeometry = scaleGeometryPaths(
      converted.strokeGeometry,
      scale.stroke.x,
      scale.stroke.y
    )
  }
  // A path that changes shape plays at the instance's size, as its outline is drawn.
  const shape = converted.keyframeTracks?.[SHAPE_ADDRESS]
  if (shape && converted.keyframeTracks) {
    const scaled = [scale.fill.x, 0, 0, 0, scale.fill.y, 0, 0, 0, 1] as const
    converted.keyframeTracks = {
      ...converted.keyframeTracks,
      [SHAPE_ADDRESS]: {
        ...shape,
        keyframes: shape.keyframes.map((keyframe) =>
          keyframe.value.type === 'PATH'
            ? {
                ...keyframe,
                value: {
                  type: 'PATH',
                  value: transformVectorNetwork([...scaled], keyframe.value.value)
                }
              }
            : keyframe
        )
      }
    }
  }
}

/** What an occurrence tree needs beyond the graph it is written into. */
export interface MaterializeInstanceOptions {
  blobs?: Uint8Array[]
  /** The grid the tree is placed in, when its parent is one. */
  parentGrid?: SavedGrid
  /** Graph ids for occurrences a component definition already materialized. */
  sourceChildren?: ReadonlyMap<InstanceOccurrence, SourceChild>
  /** Nodes to update in place rather than create, keyed by occurrence. */
  existingNodes?: ReadonlyMap<InstanceOccurrence, SceneNode>
  /**
   * The id to create a layer under that is a record of its own, not a copy inside an instance:
   * its saved GUID, so it keeps one id across loads. Undefined creates it under a fresh id.
   */
  recordId?: (occurrence: InstanceOccurrence) => string | undefined
  /**
   * The motion a record's layer plays, read from records apart from it, such as its tracks, and
   * beside its path `own`, which a shape track is read onto.
   */
  motion?: (
    record: InstanceOccurrence['properties'],
    own: VectorNetwork | null
  ) => Partial<SceneNode>
}

/** A document or a variable is a resource record, never a node in an expansion. */
function assertMaterializableType(
  nodeType: 'DOCUMENT' | 'VARIABLE' | SceneNode['type']
): asserts nodeType is SceneNode['type'] {
  if (nodeType === 'DOCUMENT' || nodeType === 'VARIABLE') {
    throw new Error(`Cannot materialize ${nodeType} as an instance descendant`)
  }
}

/**
 * Whether a component's layer can be the one a saved copy of `type` copies. It can have become
 * another kind since the file loaded, such as a detached instance; the sync that follows a load
 * into an edited graph brings the copy after it.
 */
function canCopy(layer: SceneNode | undefined, type: SceneNode['type']): boolean {
  return layer?.type === type || layer?.source.editedFields.includes('type') === true
}

export function materializeInstance(
  graph: SceneGraph,
  parentId: string,
  occurrence: InstanceOccurrence,
  components: ReadonlyMap<string, string>,
  options: MaterializeInstanceOptions = {}
): MaterializedInstance {
  const {
    blobs = [],
    sourceChildren = new Map(),
    existingNodes = new Map(),
    recordId,
    motion,
    parentGrid
  } = options
  if (!graph.getNode(parentId)) throw new Error('Missing materialization parent')
  const prepared = new Map<InstanceOccurrence, ReturnType<typeof nodeChangeToLayer>>()
  const validate = (current: InstanceOccurrence, around: SavedGrid | undefined): void => {
    if (prepared.has(current)) throw new Error('Repeated or cyclic instance occurrence')
    const layer = nodeChangeToLayer(current.properties, blobs, 'occurrence', around)
    const { nodeType, props: converted } = layer
    if (motion)
      Object.assign(converted, motion(current.properties, converted.vectorNetwork ?? null))
    scaleInheritedOutlines(converted, current)
    if (nodeType === 'TEXT' && current.derivedSize) {
      converted.derivedLayout = { width: current.derivedSize.x, height: current.derivedSize.y }
    }
    assertMaterializableType(nodeType)
    const existing = existingNodes.get(current)
    if (existing && (graph.getNode(existing.id) !== existing || existing.type !== nodeType)) {
      throw new Error(`Invalid preallocated occurrence ${current.sourceId}`)
    }
    prepared.set(current, layer)
    const sourceChildId = sourceChildren.get(current)?.id
    if (sourceChildId && !canCopy(graph.getNode(sourceChildId), nodeType)) {
      throw new Error(`Invalid source child for ${current.sourceId}`)
    }
    if (current.mainComponentId !== null) {
      const id = components.get(current.mainComponentId)
      if (!id || graph.getNode(id)?.type !== 'COMPONENT') {
        throw new Error(`Missing materialized component ${current.mainComponentId}`)
      }
    }
    for (const child of current.children) validate(child, layer.grid)
  }
  validate(occurrence, parentGrid)
  const nodes = new Map<InstanceOccurrence, SceneNode>(existingNodes)
  const applyBindingClaims = (current: InstanceOccurrence, node: SceneNode): void => {
    for (const claim of current.bindingClaims)
      if (claim.origin === 'assignment' && claim.field === 'visible')
        setLayerOverride(graph, node, 'visible', node.visible)
  }
  /**
   * A copy inside an instance is named after the instance it sits in and the component layer it
   * copies, the path Figma addresses it by. A record of its own, slot content an instance holds
   * included, takes its saved GUID, so every reading of the file names it alike; anything else
   * gets a fresh id.
   */
  const layerId = (
    current: InstanceOccurrence,
    container: SceneNode | undefined,
    inContent: boolean
  ): string | undefined => {
    const source = sourceChildren.get(current)
    const scope = source && (nodes.get(source.scope) ?? container)
    if (container && source && scope) return copyLayerId(graph, instanceScope(scope), source)
    return !container || inContent ? recordId?.(current) : undefined
  }
  const createLayer = (
    current: InstanceOccurrence,
    nodeType: SceneNode['type'],
    parent: string,
    props: Partial<SceneNode>,
    container: SceneNode | undefined,
    inContent: boolean
  ): SceneNode => {
    const id = layerId(current, container, inContent)
    return id
      ? graph.createNodeWithId(id, nodeType, parent, props)
      : graph.createNode(nodeType, parent, props)
  }
  /** `inContent` for a layer of slot content, a record of its own down to any instance in it. */
  const create = (
    current: InstanceOccurrence,
    parent: string,
    container?: SceneNode,
    inContent = false
  ): SceneNode => {
    const layer = prepared.get(current)
    if (!layer) throw new Error('Missing prepared occurrence')
    const { nodeType, props } = layer
    assertMaterializableType(nodeType)
    const metadata = occurrenceMetadata(current, props)
    // Each occurrence is created once, so its identity is written onto its prepared `props`.
    const propsWithIdentity = Object.assign(props, {
      variableAssignmentScales: occurrenceAssignmentScales(current),
      componentScale: occurrenceScale(current),
      variableBindingScales: {
        ...numericVariableBindingScales(
          props.boundVariables ?? {},
          current.layoutScale ?? 1,
          current.variableBindingScales
        ),
        ...effectBindingScales(props.variableBindingScales, current.scaleSavedInOwnEffectBindings)
      },
      // Only an instance names a component; a copy is linked to its layer by its id.
      componentId:
        current.mainComponentId === null ? null : components.get(current.mainComponentId),
      source: metadata
    })
    const existing = existingNodes.get(current)
    if (existing && existing.parentId !== parent) {
      throw new Error(`Preallocated occurrence has wrong parent ${current.sourceId}`)
    }
    const node =
      existing ?? createLayer(current, nodeType, parent, propsWithIdentity, container, inContent)
    if (existing) graph.updateNode(existing.id, propsWithIdentity)
    const sharedSource = graph.getNode(sourceChildren.get(current)?.id ?? '')
    if (sharedSource) shareUnchanged(node, sharedSource)
    nodes.set(current, node)
    // A copy is completed from the frame it copies, once this instance's overrides are recorded.
    if (!isInstanceLayerId(node.id)) readGeneratedFrame(graph, node, current.properties, blobs)
    const generated = isGeneratedFrame(node) ? [...node.childIds] : []
    if (existing && current !== occurrence && node.type === 'COMPONENT') return node
    applyBindingClaims(current, node)
    recordOwnerAssignments(graph, node, current)
    recordSwappedCopy(graph, node)
    const contentBelow = holdsSlotContent(current, node, inContent)
    const children = current.children.map(
      (child) =>
        create(child, node.id, node.type === 'INSTANCE' ? node : container, contentBelow).id
    )
    node.childIds = union(children, generated)
    return node
  }
  const root = create(occurrence, parentId)
  recordPropertyClaims(graph, nodes)
  completeGeneratedCopies(graph, nodes, sourceChildren, blobs)
  return { root, nodes }
}

/** A nested instance showing another component than the layer it copies is swapped. */
function recordSwappedCopy(graph: SceneGraph, node: SceneNode): void {
  if (node.type !== 'INSTANCE' || !isInstanceLayerId(node.id)) return
  const source = instanceLayerSource(graph, node)
  // One copying a layer detached since the file loaded is no swap: it follows the layer.
  if (source?.type === 'INSTANCE' && source.componentId !== node.componentId)
    setLayerOverride(graph, node, 'componentId', node.componentId)
}

/**
 * Slot frames in nested copies that show content of the instance's own, as built: layers that are
 * not copies, or nothing where the component's layer assigns content. The owner records each
 * such assignment, which is what makes the content the copy's rather than its component's.
 */
export function recordOwnedSlots(graph: SceneGraph, nodes: Iterable<SceneNode>): void {
  for (const frame of nodes) {
    const propertyId = slotPropertyId(frame)
    const holder =
      propertyId && frame.parentId
        ? graph.closest(frame.parentId, (node) => node.type === 'INSTANCE')
        : undefined
    const address = holder && parseInstanceLayerId(holder.id)
    if (!propertyId || !holder || !address) continue
    if (!Object.hasOwn(holder.componentPropertyAssignments, propertyId)) continue
    const children = graph.getChildren(frame.id)
    const inherited =
      children.length > 0
        ? children.every((child) => parseInstanceLayerId(child.id)?.owner === address.owner)
        : Object.hasOwn(
            instanceLayerSource(graph, holder)?.componentPropertyAssignments ?? {},
            propertyId
          )
    if (inherited) continue
    const value = holder.componentPropertyAssignments[propertyId]
    setLayerOverride(graph, holder, assignmentOverrideField(propertyId), value)
  }
}

/** Whether the layers below `node` are slot content: records of their own down to an instance. */
function holdsSlotContent(
  current: InstanceOccurrence,
  node: SceneNode,
  inContent: boolean
): boolean {
  return current.slotContentId !== undefined || (inContent && node.type !== 'INSTANCE')
}

/** Property values outer instances give a nested instance, recorded on its outermost one. */
function recordOwnerAssignments(
  graph: SceneGraph,
  node: SceneNode,
  { ownerAssignedProperties = [] }: InstanceOccurrence
): void {
  if (!isInstanceLayerId(node.id)) return
  for (const propertyId of ownerAssignedProperties) {
    if (Object.hasOwn(node.componentPropertyAssignments, propertyId)) {
      setLayerOverride(
        graph,
        node,
        assignmentOverrideField(propertyId),
        node.componentPropertyAssignments[propertyId]
      )
    }
  }
}

/** Whether a raw claim actually carries the scene value its kind maps to. */
function claimApplies(field: OverrideField, value: unknown, target: SceneNode): boolean {
  if (field.kind === 'text')
    return typeof value === 'object' && value !== null && 'characters' in value
  // A text style claim names the style the layer took, or clears the component's; one that
  // resolved to neither, such as a library style missing here, is not claimed.
  if (field.kind === 'text-style') return Boolean(target.textStyleId) || isClearedStyle(value)
  return true
}

/**
 * A claimed paint carries its colour alias inside the paint, so the binding it declares is
 * part of the claim too; otherwise a later component sync restores the component's binding.
 */
function recordPaintBindingClaims(
  graph: SceneGraph,
  target: SceneNode,
  scene: keyof SceneNode,
  paints: unknown
): void {
  if (!Array.isArray(paints)) return
  let declared = false
  for (const [index, paint] of paints.entries()) {
    const alias = (paint as Paint).colorVar?.value?.alias
    if (!alias) continue
    const field = bindingOverrideField(`${scene}/${index}/color`)
    setLayerOverride(graph, target, field, target.boundVariables[`${scene}/${index}/color`] ?? null)
    declared = true
  }
  if (declared) setLayerOverride(graph, target, 'boundVariables')
}

function recordVariableModeClaims(graph: SceneGraph, target: SceneNode, claim: NodeChange): void {
  if (!claim.variableModeBySetMap) {
    return
  }
  for (const collection of variableModeLayer(claim).keys()) {
    const field = variableModeOverrideField(collection)
    setLayerOverride(graph, target, field)
  }
}

/** An instance claims its interactions one by one: the ones it changes and adds, and removals. */
function recordInteractionClaims(graph: SceneGraph, target: SceneNode, claim: NodeChange): void {
  for (const saved of savedInteractions(claim.prototypeInteractions)) {
    if (saved.record.id === undefined) continue
    const field = interactionOverrideField(saved.id)
    const change =
      saved.removed || !isLinkChange(saved.record) ? null : readInteractionChange(saved)
    if (change) setLayerOverride(graph, target, field, change)
    // Any other change is kept as the interaction it makes, if the layer has one to change.
    else if (saved.removed || target.interactions.some(({ id }) => id === saved.id))
      setLayerOverride(graph, target, field)
  }
}

/** A claimed effect carries its properties' aliases, so its bindings are part of the claim too. */
function recordEffectBindingClaims(graph: SceneGraph, target: SceneNode, effects: unknown): void {
  if (!Array.isArray(effects)) return
  let declared = false
  const indexes = modeledEffectIndexes(effects as KiwiEffect[])
  for (const [rawIndex, effect] of (effects as KiwiEffect[]).entries()) {
    const index = indexes[rawIndex]
    if (index === null) continue
    for (const property of EFFECT_BINDING_PROPERTIES) {
      if (!effectVariableBinding(effect, property)) {
        continue
      }
      const path = effectBindingField(index, property)
      setLayerOverride(
        graph,
        target,
        bindingOverrideField(path),
        target.boundVariables[path] ?? null
      )
      declared = true
    }
  }
  if (declared) setLayerOverride(graph, target, 'boundVariables')
}

function recordPropertyClaims(
  graph: SceneGraph,
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
): void {
  for (const [ownerOccurrence, owner] of nodes) {
    // A copy of a nested instance carries the claims of the component that holds it, which its
    // copies show already; only an instance of its own declares overrides.
    if (owner.type !== 'INSTANCE' || isInstanceLayerId(owner.id)) continue
    for (const claim of ownerOccurrence.propertyClaims) {
      const targetOccurrence = resolveOccurrencePath(ownerOccurrence, claim.path)
      const target = nodes.get(targetOccurrence)
      if (!target) throw new Error('Unmaterialized property claim target')
      for (const raw of Object.keys(OVERRIDE_FIELDS) as RawOverrideField[]) {
        if (!(raw in claim.properties)) continue
        const field = OVERRIDE_FIELDS[raw]
        if (!claimApplies(field, claim.properties[raw], target)) continue
        for (const scene of field.scene) setLayerOverride(graph, target, scene)
        if (field.kind === 'paint')
          recordPaintBindingClaims(graph, target, field.scene[0], claim.properties[raw])
        if (raw === 'effects') recordEffectBindingClaims(graph, target, claim.properties[raw])
      }
      recordVariableBindingClaims(graph, target, claim.properties)
      recordVariableModeClaims(graph, target, claim.properties)
      recordInteractionClaims(graph, target, claim.properties)
    }
  }
}
