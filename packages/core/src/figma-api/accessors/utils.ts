import { isEqual } from 'es-toolkit/predicate'
import type * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { connectorSublayers } from '@open-pencil/scene-graph/connectors'
import {
  fitEnclosingGroups,
  fitBooleansAroundLayers,
  type GroupFitOptions
} from '@open-pencil/scene-graph/group-bounds'
import {
  bindingOverrideFields,
  recordInstanceOverride,
  refreshInstanceOverrideValues
} from '@open-pencil/scene-graph/instances'
import { styleDetachmentChanges } from '@open-pencil/scene-graph/shared-styles'
import { slotScope, type SlotScope } from '@open-pencil/scene-graph/slots'
import { regionFillChanges } from '@open-pencil/scene-graph/vector-network'

import { assertNodeEditable } from '#core/editor/capabilities'
import { claimSlot } from '#core/figma-api/claims'
import { bindGraph, graphOf } from '#core/figma-api/graph'
import { flushPendingComponentSync } from '#core/figma-api/pending-sync'
import type { NodeProxyHost } from '#core/figma-api/proxy'
import { parseFigma } from '#core/figma-api/validation'
import { textAutoResizeChanges } from '#core/layout/text/auto-resize'

export interface NodeProxyInternals {
  id: symbol
  api: symbol
}

export type ProxyThis = Record<symbol, unknown>

export function nodeId(target: ProxyThis, internals: NodeProxyInternals): string {
  return target[internals.id] as string
}

export function raw(target: ProxyThis, internals: NodeProxyInternals): SceneNode {
  const id = nodeId(target, internals)
  const graph = graphOf(target)
  flushPendingComponentSync(graph, id)
  const node = graph.getNode(id)
  if (!node) throw new Error(`Node ${id} has been removed`)
  return node
}

/**
 * The layer a node's strokes live on, as a proxy target: a connector keeps its stroke on its
 * line, which Figma presents as the connector's own.
 */
export function strokeOwner(target: ProxyThis, internals: NodeProxyInternals): ProxyThis {
  const node = raw(target, internals)
  if (node.type !== 'CONNECTOR') return target
  const scene = graphOf(target)
  const line = connectorSublayers(scene, node)?.line
  if (!line) return target
  const owner: ProxyThis = Object.create(target)
  Object.defineProperty(owner, internals.id, { value: line.id })
  bindGraph(owner, scene)
  return owner
}

export function assertProxyEditable(target: ProxyThis, internals: NodeProxyInternals): void {
  assertNodeEditable(graphOf(target), nodeId(target, internals))
}

/**
 * Readies an edit to a field a layer inside an instance always takes from its component. Figma
 * refuses it there, naming the setter and the property it would have overridden (Figma desktop
 * 126); an async method's rejection names no setter, so it passes none. Slot content is the
 * instance's own and keeps the edit: a slot still showing the component's default content is
 * claimed first, as Figma does on the first edit, so a later sync leaves it alone. A layer of a
 * read-only library definition is refused before anything is claimed.
 */
export function prepareFollowedFieldEdit(...edit: Parameters<typeof followedFieldScope>): void {
  const [scene] = edit
  const scope = followedFieldScope(...edit)
  if (scope?.kind === 'slot') claimSlot(scene, scope)
}

/**
 * The slot scope an edit to a field a layer always takes from its component is made in, refusing it
 * as `prepareFollowedFieldEdit` does but claiming nothing, for a setter with more to check first.
 */
export function followedFieldScope(
  scene: SceneGraph,
  node: SceneNode,
  setter: string | null,
  property:
    | 'relative-transform'
    | 'vertical-constraint'
    | 'is-mask'
    | 'mask-type'
    | 'vector-data'
    | 'handle-mirroring'
    | 'stack-counter-align-content'
    | 'shape-type'
    | 'keyframe-track'
    | 'animation-style'
    | 'timeline'
    | 'grid-row-span'
    | 'grid-column-span'
    | 'grid-child-horizontal-align'
    | 'grid-child-vertical-align'
    | 'grid-auto-tracks'
    | 'grid-items-positioning'
): SlotScope | null {
  assertNodeEditable(scene, node.id)
  if (!node.parentId) return null
  const scope = slotScope(scene, node.parentId)
  if (scope.kind === 'locked') {
    const message = `This property cannot be overridden in an instance: ${property}`
    throw new Error(setter ? `in set_${setter}: ${message}` : message)
  }
  return scope
}

/** Fields whose change can move a node's bounds or drop it from its group's, so groups refit. */
const GEOMETRY_FIELDS: ReadonlySet<string> = new Set([
  'visible',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'skew',
  'flipX',
  'flipY'
])

/**
 * Refits the groups and booleans around a node's parent, as Figma does after a script changes it:
 * the parent's own, and a boolean's past a frame it takes as an operand.
 */
export function fitGroupsAround(
  graph: SceneGraph,
  parentId: string | null | undefined,
  options: GroupFitOptions
): void {
  if (parentId) fitEnclosingGroups(graph, [parentId], options)
}

/** Refit options of the API a proxy belongs to. */
export function hostFitOptions(target: ProxyThis, internals: NodeProxyInternals): GroupFitOptions {
  return (target[internals.api] as NodeProxyHost).groupFitOptions
}

export function updateNode(
  target: ProxyThis,
  internals: NodeProxyInternals,
  changes: Partial<SceneNode>
): void {
  assertProxyEditable(target, internals)
  applyLayerChanges(
    graphOf(target),
    nodeId(target, internals),
    changes,
    hostFitOptions(target, internals)
  )
}

/**
 * A field Figma's plugin API reads as the layer stores it, under `property` when Figma names it
 * apart from the field, and sets only to a value `schema` takes: any other is refused with
 * Figma's own message, so it never reaches the layer.
 */
export function fieldAccessor<F extends keyof SceneNode>(
  internals: NodeProxyInternals,
  field: F,
  schema: v.GenericSchema<unknown, SceneNode[F]>,
  property: string = field
): PropertyDescriptor {
  return {
    get(this: ProxyThis): SceneNode[F] {
      return raw(this, internals)[field]
    },
    set(this: ProxyThis, value: unknown) {
      const parsed = parseFigma(schema, value, `set_${property}`, property)
      updateNode(this, internals, { [field]: parsed })
    }
  }
}

/**
 * Changes a layer as the plugin API's setters do: auto-sizing text measures its new content, a
 * vector's regions take its new fills, an edit to a style's fields leaves the style, overrides
 * record only what changed, and the groups around a moved or resized layer refit. A change that
 * follows the layer's source, such as a style it uses, records no override, but updates the values
 * of fields the layer's instance already overrides.
 */
export function applyLayerChanges(
  g: SceneGraph,
  id: string,
  changes: Partial<SceneNode>,
  fitOptions: GroupFitOptions,
  recordOverrides = true
): void {
  const applied = Object.fromEntries(
    Object.keys(changes)
      .filter((key) => Reflect.get(changes, key) !== undefined)
      .map((key) => [key, Reflect.get(changes, key)])
  ) as Partial<SceneNode>
  if (Object.keys(applied).length === 0) return
  const before = g.getNode(id)
  Object.assign(applied, textAutoResizeChanges(g, before, applied))
  if (before) Object.assign(applied, regionFillChanges(before, applied))
  const edit = before ? styleDetachmentChanges(before, applied) : applied
  // Figma overrides only what an edit changes, so setting a layer's own value claims nothing.
  const changed = Object.keys(edit).filter(
    (key) => !before || !isEqual(Reflect.get(edit, key), Reflect.get(before, key))
  )
  const claimed = before ? [...changed, ...bindingOverrideFields(before, edit)] : changed
  g.updateNode(id, edit)
  if (recordOverrides) recordInstanceOverride(g, id, claimed)
  else refreshInstanceOverrideValues(g, id, claimed)
  // A group follows where its layers sit; a boolean's result follows any change to its layers.
  if (Object.keys(edit).some((key) => GEOMETRY_FIELDS.has(key))) {
    fitGroupsAround(g, g.getNode(id)?.parentId, fitOptions)
  } else {
    fitBooleansAroundLayers(g, [id], fitOptions)
  }
}
