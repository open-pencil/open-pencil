import { isEqual } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  populateInstanceChildren,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'

import { capsule } from '../capsule'
import type { PixsoResources } from '../fields'
import { sameFixedLeaf } from '../fixed-leaf'
import { propertyPlan, type NestedText } from '../nested-text'
import { MAX_EXPANSION_DEPTH } from '../occurrence'
import type { VariableModes } from '../variables'
import { list, record, type PixsoLayer as Layer } from '../wire'
import type { InstanceLink } from './target'

const ROOT_PLACEMENT_FIELDS = [
  'id',
  'type',
  'name',
  'parentId',
  'childIds',
  'x',
  'y',
  'source'
] as const
const NESTED_PLACEMENT_FIELDS = new Set<keyof SceneNode>([...ROOT_PLACEMENT_FIELDS, 'visible'])
const STRETCH_PLACEMENT_FIELDS = new Set<keyof SceneNode>([
  ...ROOT_PLACEMENT_FIELDS,
  'width',
  'fillGeometry'
])

export type ReportLoss = (kind: string, id: string) => void

export interface InstanceContext {
  readonly graph: SceneGraph
  readonly nodeIds: ReadonlyMap<string, string>
  readonly layers: ReadonlyMap<string, Layer>
  readonly children: ReadonlyMap<string, Layer[]>
  readonly resources: PixsoResources
  readonly componentStatus: ReadonlyMap<string, boolean>
  readonly replacedPaints: ReadonlySet<string>
  readonly pendingProperties: Set<string>
  readonly pendingBindings: Set<string>
  readonly note: ReportLoss
}

export interface PendingInstance {
  node: SceneNode
  layer: Layer
  target?: InstanceLink
  modes: VariableModes
  template: boolean
}

function linkedPaintsMatch(raw: RuntimeMessage, master: SceneNode) {
  if (raw.inheritFillStyleID && !master.fillStyleId) return false
  if (raw.inheritStrokeStyleID && !master.strokeStyleId) return false
  for (const [source, field] of [
    ['fillPaints', 'fills'],
    ['strokePaints', 'strokes']
  ] as const) {
    if (
      list(raw[source]).some(
        (p, i) => record(p)?.colorVar && !master.boundVariables[`${field}/${i}/color`]
      )
    )
      return false
  }
  return true
}

function layoutIsPlacement(node: SceneNode) {
  return isEqual(node.derivedLayout, {
    ...node.derivedLayout,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height
  })
}

function nestedRootMatches(
  master: SceneNode,
  instance: SceneNode,
  outline: boolean,
  opacity: number | undefined
) {
  for (const field of Object.keys(master) as (keyof SceneNode)[]) {
    if (NESTED_PLACEMENT_FIELDS.has(field)) continue
    if (field === 'fillGeometry' && outline) continue
    if (field === 'opacity' && opacity !== undefined && instance.opacity === opacity) continue
    if (
      field === 'derivedLayout' &&
      master.derivedLayout &&
      instance.derivedLayout &&
      layoutIsPlacement(master) &&
      layoutIsPlacement(instance)
    )
      continue
    if (!isEqual(master[field], instance[field])) return false
  }
  return true
}

function nestedMasterMatches(
  { graph, layers, nodeIds, resources, replacedPaints }: InstanceContext,
  target: string,
  nested: NestedText,
  master: SceneNode,
  instance: SceneNode
) {
  const source = nested.visible.source
  if (replacedPaints.has(target) || replacedPaints.has(source)) return false
  const raw = layers.get(target)?.raw
  if (!raw || !linkedPaintsMatch(raw, master)) return false
  const placed = layers.get(source)?.raw
  if (!placed) return false
  // Reject malformed or foreign geometry even when decoding dropped it
  // and the two SceneNodes would otherwise look identical.
  const outline = !isEqual(raw.fillGeometry, placed.fillGeometry)
  if (
    outline &&
    (!capsule(raw, placed, resources.blobs) ||
      master.fillGeometry.length !== 1 ||
      instance.fillGeometry.length)
  )
    return false
  const child = graph.getChildren(master.id).at(0)
  if (
    child?.type !== 'TEXT' ||
    child.id !== nodeIds.get(nested.text.source) ||
    master.childIds.length !== 1
  )
    return false
  return nestedRootMatches(master, instance, outline, nested.opacity)
}

function stretchMasterMatches(
  { graph, nodeIds }: InstanceContext,
  sourceId: string,
  master: SceneNode,
  instance: SceneNode
) {
  const child = graph.getChildren(master.id).at(0)
  if (
    !child?.fillStyleId ||
    child.id !== nodeIds.get(sourceId) ||
    child.layoutAlignSelf !== 'STRETCH' ||
    master.childIds.length !== 1
  )
    return false
  return (Object.keys(master) as (keyof SceneNode)[]).every(
    (field) => STRETCH_PLACEMENT_FIELDS.has(field) || isEqual(master[field], instance[field])
  )
}

function suitableMaster(context: InstanceContext, link: InstanceLink, instance: SceneNode) {
  const { graph, nodeIds, layers, replacedPaints, componentStatus } = context
  const target = link.master
  const id = nodeIds.get(target)
  const master = id ? graph.getNode(id) : undefined
  if (master?.type !== 'COMPONENT') return undefined
  if (link.leaf) {
    const base = layers.get(target)
    if (base && !replacedPaints.has(target) && sameFixedLeaf(instance, master, base.raw))
      return master
    return undefined
  }
  if (link.nested)
    return nestedMasterMatches(context, target, link.nested, master, instance) ? master : undefined
  if (link.stretch)
    return stretchMasterMatches(context, link.stretch.id, master, instance) ? master : undefined
  if (!componentStatus.get(target)) return undefined
  return master.width === instance.width && master.height === instance.height ? master : undefined
}

function descendantCount(graph: SceneGraph, master: SceneNode, budget: number) {
  const stack = [{ node: master, depth: 0 }]
  let descendants = 0
  while (stack.length) {
    const item = stack.pop()
    if (!item || item.depth >= MAX_EXPANSION_DEPTH) return undefined
    descendants += item.node.childIds.length
    if (descendants > budget) return undefined
    for (const id of item.node.childIds) {
      const node = graph.getNode(id)
      if (!node) return undefined
      if (node.childIds.length) stack.push({ node, depth: item.depth + 1 })
    }
  }
  return descendants
}

function applyLinkedEdits(
  { graph, nodeIds }: InstanceContext,
  node: SceneNode,
  target: InstanceLink
) {
  if (target.leaf) {
    recordInstanceOverride(graph, node.id, ['width', 'height'])
    return
  }
  if (target.stretch) {
    const copy = graph.getChildren(node.id)[0]
    const outline = target.stretch.outline
    graph.updateNode(copy.id, {
      width: node.width,
      ...(outline ? { fillGeometry: [structuredClone(outline)] } : {})
    })
    recordInstanceOverride(graph, node.id, ['width', 'height'])
    recordInstanceOverride(graph, copy.id, ['fillStyleId'])
    return
  }
  if (!target.edits.size) return
  const copies = new Map(graph.getChildren(node.id).map((child) => [child.componentId, child]))
  for (const [id, edit] of target.edits) {
    const source = nodeIds.get(id)
    const copy = id === target.master ? node : source && copies.get(source)
    if (!copy) throw new Error(`Missing linked Pixso copy ${id}`)
    graph.updateNode(copy.id, edit)
    recordInstanceOverride(graph, copy.id, Object.keys(edit))
  }
}

/** Clone a verified master, or leave the placement untouched for preview expansion. */
export function linkInstance(
  context: InstanceContext,
  { node, layer, target }: PendingInstance,
  budget: number
) {
  if (!target) return undefined
  const master = suitableMaster(context, target, node)
  if (!master) return undefined
  const { graph, nodeIds, note } = context
  const count = descendantCount(graph, master, budget)
  if (count === undefined) return undefined
  const properties = target.nested ? propertyPlan(target.nested, graph, nodeIds, node) : undefined
  if (target.nested && !properties) return undefined
  if (target.leaf) {
    graph.updateNode(node.id, { type: 'INSTANCE' })
    note('instance-linked-fixed-leaf', layer.id)
  }
  if (properties) {
    graph.updateNode(node.id, { type: 'INSTANCE' })
    for (const [id, edit] of properties) graph.updateNode(id, edit)
    note('instance-linked-nested-text', layer.id)
  }
  graph.updateNode(node.id, { componentId: master.id })
  populateInstanceChildren(graph, node.id, master.id)
  applyLinkedEdits(context, node, target)
  if (target.stretch) note('instance-linked-stretch', layer.id)
  if (target.parametricCircles) note('instance-parametric-circle', layer.id)
  return count
}
