import type { SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { assignedValues } from '../assigned-values'
import { attachHugLabels } from '../hug-label'
import { PixsoOccurrencePreview } from '../occurrence'
import { assignments } from '../properties'
import { recoverPreview, type PixsoInstanceRecovery } from '../reader/preview-recovery'
import type { PixsoSharedStyles } from '../styles'
import { list, record, type PixsoLayer as Layer } from '../wire'
import { linkInstance, type InstanceContext, type PendingInstance } from './links'
import { layerTypes } from './target'

// Per import, bound descendants linked directly or recovered from previews.
const MAX_INSTANCE_COPIES = 100_000
// Separately cap all expanded preview layers, including ones later linked.
const MAX_PREVIEW_LAYERS = 500_000

const ASSIGNMENT_PREVIEW_ISSUES = new Set([
  'instance-cache-fields-not-applied',
  'text-glyphs-local-proof'
])
const HUG_PREVIEW_ISSUES = new Set([
  ...ASSIGNMENT_PREVIEW_ISSUES,
  'instance-override-fields-not-applied',
  'paint-binding-local-value',
  'style-local-value'
])

interface PropertyCandidate {
  node: SceneNode
  layer: Layer
  count: number
  template: boolean
}

function isHugCandidate(layer: Layer, expanded: number, issues: ReadonlySet<string>) {
  if ([...issues].some((issue) => !HUG_PREVIEW_ISSUES.has(issue))) return false
  const count = list(layer.raw.componentPropAssignment).length
  if ([9, 10, 23].includes(expanded)) return count === 3
  if (expanded === 5) return count === 1 || count === 2
  return (
    expanded === 3 &&
    count === 2 &&
    list(record(layer.raw.symbolData)?.symbolOverrides).length === 3
  )
}

function linkAssignedValues(
  context: InstanceContext,
  candidates: PropertyCandidate[],
  budget: number
) {
  const { graph, note } = context
  for (const { node, layer, count } of candidates) {
    const edits = count <= budget && assignedValues(context, layer, node, count)
    if (!edits) {
      note('instance-materialized-as-frame', layer.id)
      continue
    }
    for (const [id, edit] of edits) graph.updateNode(id, edit)
    recordInstanceOverride(graph, node.id, ['name'])
    budget -= count
    note('instance-linked-assigned-values', layer.id)
  }
  return budget
}

function linkHugCandidates(
  context: InstanceContext,
  candidates: PropertyCandidate[],
  budget: number,
  slots: boolean
) {
  if (!candidates.length) return
  const linked = attachHugLabels(
    { ...context, variables: context.resources.variables, blobs: context.resources.blobs },
    candidates,
    budget,
    slots
  )
  for (const { layer } of candidates)
    context.note(
      linked.has(layer.id) ? 'instance-linked-hug-label' : 'instance-materialized-as-frame',
      layer.id
    )
}

function previewType(layer: Layer) {
  if (layer.kind === 'INSTANCE' || layer.kind === 'SYMBOL') return 'FRAME'
  return layerTypes.get(layer.kind)
}

/** Resolve instances after all physical layers and shared resources exist. */
export function populateInstances(
  context: InstanceContext,
  styles: PixsoSharedStyles,
  pending: PendingInstance[],
  recovery: PixsoInstanceRecovery = {}
) {
  const { graph, layers, children, resources, note } = context
  const hugs: PropertyCandidate[] = []
  const direct: PropertyCandidate[] = []
  let budget = MAX_INSTANCE_COPIES
  const badgeSourceBindings = new Map<string, () => void>()
  const preview = new PixsoOccurrencePreview(
    graph,
    layers,
    children,
    resources,
    styles,
    previewType,
    MAX_PREVIEW_LAYERS
  )
  // Placed designs are more useful than previews inside a master template.
  pending.sort((a, b) => Number(a.template) - Number(b.template))
  for (const item of pending) {
    const { node, layer, modes, template } = item
    const count = linkInstance(context, item, budget)
    if (count !== undefined) {
      budget -= count
      continue
    }
    if (node.type !== 'FRAME') graph.updateNode(node.id, { type: 'FRAME' })
    const issues = new Set<string>()
    const expanded = preview.expand(node.id, layer.raw, modes, (issue) => {
      issues.add(issue)
      note(issue, layer.id)
    })
    if (!expanded) {
      note('instance-materialized-as-frame', layer.id)
      continue
    }
    const linked = recoverPreview(
      context,
      item,
      expanded,
      issues,
      budget,
      recovery,
      badgeSourceBindings
    )
    if (linked) {
      note(`instance-linked-${linked}`, layer.id)
      budget -= expanded
      continue
    }
    const candidate = { node, layer, count: expanded, template }
    if (recovery.hugLabels && isHugCandidate(layer, expanded, issues)) hugs.push(candidate)
    else if (
      !template &&
      [...issues].every((issue) => ASSIGNMENT_PREVIEW_ISSUES.has(issue)) &&
      assignments(layer.raw).length
    )
      direct.push(candidate)
    else note('instance-materialized-as-frame', layer.id)
  }
  budget = linkAssignedValues(context, direct, budget)
  linkHugCandidates(context, hugs, budget, recovery.slots === true)
  for (const [sourceId, apply] of badgeSourceBindings) {
    apply()
    context.pendingBindings.delete(sourceId)
  }
}
