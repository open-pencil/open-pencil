import type { SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { dualLabelSwatch } from '../dual-label-swatch'
import { linkHeadingDivider } from '../heading-divider'
import type { InstanceContext, PendingInstance } from '../instance/links'
import { planPlainHugLabel, provePlainHugLabel } from '../plain-hug-label'
import { authoredLabel, matchesLabelPreview } from '../plain-label'
import { matchesRectanglePreview, rectanglePlacement } from '../rectangle-cache'
import { guid, record, type PixsoLayer as Layer } from '../wire'
import { linkDuplicateVectors } from './vector-preview'

/** Closed, opt-in recovery scopes; a failed proof leaves the placed snapshot intact. */
export interface PixsoInstanceRecovery {
  readonly hugLabels?: boolean
  readonly slots?: boolean
  readonly plainRectangles?: boolean
  readonly plainLabels?: boolean
  readonly naturalWidthLabels?: boolean
  readonly duplicateVectorCache?: boolean
  readonly unitVectorWidth?: boolean
  readonly vectorPaintOverrides?: boolean
  readonly dualLabelSwatch?: boolean
  readonly plainHugLabels?: boolean
  readonly headingDivider?: boolean
}

function singlePreview(
  { componentStatus, layers, graph, nodeIds, children }: InstanceContext,
  layer: Layer,
  node: SceneNode
) {
  const target = guid(record(layer.raw.symbolData)?.symbolID)
  if (!target || !componentStatus.get(target)) return undefined
  const base = layers.get(target)
  const master = graph.getNode(nodeIds.get(target) ?? '')
  const direct = children.get(target)
  if (
    !base ||
    !master ||
    direct?.length !== 1 ||
    node.childIds.length !== 1 ||
    master.childIds.length !== 1
  )
    return undefined
  const [child] = direct
  const source = graph.getNode(master.childIds[0]),
    copy = graph.getNode(node.childIds[0])
  if (!source || !copy || source.id !== nodeIds.get(child.id)) return undefined
  return { base, master, child, source, copy }
}

function linkSinglePreview(
  context: InstanceContext,
  layer: Layer,
  node: SceneNode,
  recovery: PixsoInstanceRecovery
) {
  const pair = singlePreview(context, layer, node)
  if (!pair) return undefined
  const { base, master, child, source, copy } = pair
  const { graph, resources } = context
  if (
    recovery.plainRectangles &&
    child.kind === 'RECTANGLE' &&
    rectanglePlacement(layer.raw, base.raw, child.raw, resources.blobs) &&
    matchesRectanglePreview(master, node, source, copy)
  ) {
    graph.updateNode(copy.id, { componentId: source.id, fillGeometry: [] })
    graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
    recordInstanceOverride(graph, node.id, ['width', 'height'])
    return 'plain-rectangle'
  }
  if (recovery.plainLabels && child.kind === 'TEXT') {
    const proof = authoredLabel(
      layer.raw,
      base.raw,
      child.raw,
      recovery.naturalWidthLabels === true
    )
    if (!proof || !matchesLabelPreview(master, node, source, copy, proof)) return undefined
    graph.updateNode(copy.id, { componentId: source.id })
    graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
    recordInstanceOverride(graph, node.id, ['width', 'height'])
    if (proof.opacity !== undefined) recordInstanceOverride(graph, node.id, ['opacity'])
    recordInstanceOverride(graph, copy.id, ['text'])
    return 'plain-label'
  }
  return undefined
}

function plainHugSources(
  { layers, graph, nodeIds, children }: InstanceContext,
  layer: Layer,
  node: SceneNode
) {
  const target = guid(record(layer.raw.symbolData)?.symbolID)
  if (!target) return undefined
  const base = layers.get(target)
  const master = graph.getNode(nodeIds.get(target) ?? '')
  const sources = children.get(target)
  if (!base || !master || sources?.length !== 2 || node.childIds.length !== 2) return undefined
  const [label, badge] = sources
  const leaf = children.get(badge.id)
  if (children.get(label.id)?.length || leaf?.length !== 1 || children.get(leaf[0].id)?.length)
    return undefined
  return { base, master, label, badge, nested: leaf[0] }
}

function plainHugScenePairs(
  { graph, nodeIds }: InstanceContext,
  node: SceneNode,
  { label, badge, nested }: NonNullable<ReturnType<typeof plainHugSources>>
) {
  const labelSource = graph.getNode(nodeIds.get(label.id) ?? '')
  const labelCopy = graph.getNode(node.childIds[0])
  const badgeSource = graph.getNode(nodeIds.get(badge.id) ?? '')
  const badgeCopy = graph.getNode(node.childIds[1])
  const nestedSource = graph.getNode(nodeIds.get(nested.id) ?? '')
  const nestedCopy = badgeCopy && graph.getChildren(badgeCopy.id)[0]
  if (!labelSource || !labelCopy || !badgeSource || !badgeCopy || !nestedSource || !nestedCopy)
    return undefined
  return {
    label: { source: labelSource, copy: labelCopy },
    badge: { source: badgeSource, copy: badgeCopy },
    nested: { source: nestedSource, copy: nestedCopy }
  }
}

function linkPlainHugLabel(context: InstanceContext, layer: Layer, node: SceneNode) {
  const sources = plainHugSources(context, layer, node)
  if (!sources) return false
  const { graph, resources } = context
  const { base, master, label, badge, nested } = sources
  const proof = provePlainHugLabel(
    layer.raw,
    base.raw,
    label.raw,
    badge.raw,
    nested.raw,
    resources.blobs
  )
  if (!proof) return false
  const shown = 'badgeVisible' in proof
  const pairs = plainHugScenePairs(context, node, sources)
  if (!pairs) return false
  const plan = planPlainHugLabel(
    graph,
    resources.variables,
    { source: master, copy: node },
    pairs.label,
    pairs.badge,
    pairs.nested,
    layer.raw,
    badge.raw,
    proof
  )
  if (!plan) return false
  const inherit = (target: SceneNode, bindings: Record<string, string>) =>
    graph.updateNode(target.id, {
      boundVariables: { ...target.boundVariables, ...bindings },
      variableBindingScales: {
        ...target.variableBindingScales,
        ...Object.fromEntries(Object.keys(bindings).map((k) => [k, 1]))
      }
    })
  inherit(pairs.badge.source, plan.individual)
  inherit(pairs.badge.copy, plan.individual)
  inherit(node, plan.gap)
  graph.updateNode(pairs.badge.copy.id, {
    componentId: pairs.badge.source.id,
    fillGeometry: pairs.badge.source.fillGeometry,
    ...(shown ? { derivedLayout: null } : {})
  })
  graph.updateNode(pairs.nested.copy.id, { componentId: pairs.nested.source.id })
  graph.updateNode(pairs.label.copy.id, { componentId: pairs.label.source.id })
  graph.updateNode(node.id, {
    type: 'INSTANCE',
    componentId: master.id,
    // Imported layout metadata normally comes from the FIG reader. This proved PIX
    // profile also carries independent own-HUG and placed cross-axis stretch flags.
    // Pass their translation through the existing FIG layout snapshot path: the
    // fresh-frame writer otherwise replaces the saved HUG with FIXED on a fill axis.
    source: {
      ...node.source,
      fig: {
        ...node.source.fig,
        layout: {
          stackMode: 'HORIZONTAL',
          stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
          stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
          stackCounterAlignItems: node.counterAxisAlign,
          stackPrimaryAlignItems: node.primaryAxisAlign,
          stackSpacing: node.itemSpacing,
          stackHorizontalPadding: node.paddingLeft,
          stackVerticalPadding: node.paddingTop,
          stackPaddingRight: node.paddingRight,
          stackPaddingBottom: node.paddingBottom,
          stackChildAlignSelf: node.layoutAlignSelf,
          stackWrap: node.layoutWrap,
          stackCounterSpacing: node.counterAxisSpacing ?? undefined
        }
      }
    }
  })
  // The root size column and child placements are redundant HUG snapshots.
  recordInstanceOverride(graph, pairs.label.copy.id, ['text'])
  if (shown) recordInstanceOverride(graph, pairs.badge.copy.id, ['visible'])
  return true
}

function linkDualLabelSwatch(
  { layers, graph, nodeIds, children, resources, note }: InstanceContext,
  layer: Layer,
  node: SceneNode,
  issues: ReadonlySet<string>
) {
  const target = guid(record(layer.raw.symbolData)?.symbolID)
  const base = target && layers.get(target)
  const master = target && graph.getNode(nodeIds.get(target) ?? '')
  const direct = target && children.get(target)
  if (
    !base ||
    !master ||
    !direct ||
    direct.length !== 3 ||
    master.childIds.length !== 3 ||
    node.childIds.length !== 3
  )
    return false
  const copies = graph.getChildren(node.id)
  const pairs = graph.getChildren(master.id).flatMap((source, index) => {
    const original = direct.at(index)
    const copy = copies.at(index)
    return original &&
      copy &&
      !children.get(original.id)?.length &&
      source.id === nodeIds.get(original.id)
      ? [{ source, copy, raw: original.raw }]
      : []
  })
  const proof = dualLabelSwatch(
    layer.raw,
    base.raw,
    master,
    node,
    pairs,
    resources.blobs,
    issues,
    (id) => {
      const style = graph.getNode(nodeIds.get(id) ?? '')
      return style?.sharedStyleType === 'FILL'
        ? { paints: resources.fillStylePaints(id), id: style.source.id ?? null }
        : undefined
    },
    (value) => resources.variables.localColorAlias(value)
  )
  if (!proof || typeof proof === 'string') {
    if (proof) note(`dual-label-swatch:${proof}`, layer.id)
    return false
  }
  for (const { source, copy } of pairs)
    graph.updateNode(copy.id, {
      componentId: source.id,
      ...(copy.type === 'RECTANGLE' ? { fillGeometry: [] } : {})
    })
  graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
  for (const { copy } of pairs)
    recordInstanceOverride(
      graph,
      copy.id,
      copy.type === 'TEXT' ? ['text'] : ['fills', 'fillStyleId']
    )
  return true
}

const CACHE_FIELDS = 'instance-cache-fields-not-applied'
const OVERRIDE_FIELDS = 'instance-override-fields-not-applied'

function recoverVectorPreview(
  context: InstanceContext,
  { layer, node }: PendingInstance,
  issues: ReadonlySet<string>,
  recovery: PixsoInstanceRecovery
) {
  if (
    recovery.duplicateVectorCache &&
    [...issues].every((issue) => issue === CACHE_FIELDS) &&
    linkDuplicateVectors(context, layer, node, 'cache')
  )
    return 'duplicate-vector-cache'
  if (!recovery.unitVectorWidth && !recovery.vectorPaintOverrides) return undefined
  if (![...issues].every((issue) => issue === CACHE_FIELDS || issue === OVERRIDE_FIELDS))
    return undefined
  if (
    recovery.unitVectorWidth &&
    issues.has(OVERRIDE_FIELDS) &&
    linkDuplicateVectors(context, layer, node, 'width')
  )
    return 'unit-vector-width'
  if (recovery.vectorPaintOverrides && linkDuplicateVectors(context, layer, node, 'paint'))
    return 'vector-paint'
  return undefined
}

function recoverHeadingDivider(
  context: InstanceContext,
  { layer, node }: PendingInstance,
  badgeSourceBindings: Map<string, () => void>
) {
  const { raw } = layer
  if (
    raw.stackMode !== 'VERTICAL' ||
    raw.stackPrimarySizing !== 'RESIZE_TO_FIT' ||
    raw.stackCounterSizing !== 'FIXED'
  )
    return undefined
  const { graph, nodeIds, layers, children, resources, replacedPaints } = context
  return linkHeadingDivider(
    {
      graph,
      nodeIds,
      layers,
      children,
      blobs: resources.blobs,
      replacedPaints,
      variables: resources.variables,
      badgeSourceBindings
    },
    layer,
    node
  )
}

/** Try the immediate preview proofs in priority order, before deferred property recovery. */
export function recoverPreview(
  context: InstanceContext,
  item: PendingInstance,
  expanded: number,
  issues: ReadonlySet<string>,
  budget: number,
  recovery: PixsoInstanceRecovery,
  badgeSourceBindings: Map<string, () => void>
) {
  if (item.template || expanded <= 0 || expanded > budget) return undefined
  const { layer, node } = item
  if (expanded === 1 && issues.size === 0 && (recovery.plainRectangles || recovery.plainLabels)) {
    const single = linkSinglePreview(context, layer, node, recovery)
    if (single) return single
  }
  const vector = recoverVectorPreview(context, item, issues, recovery)
  if (vector) return vector
  if (expanded === 3) {
    if (recovery.dualLabelSwatch && linkDualLabelSwatch(context, layer, node, issues))
      return 'dual-label-swatch'
    if (
      recovery.plainHugLabels &&
      [...issues].every((issue) => issue === 'text-glyphs-local-proof') &&
      linkPlainHugLabel(context, layer, node)
    )
      return 'plain-hug-label'
  }
  if (
    recovery.headingDivider &&
    expanded === 5 &&
    issues.size === 0 &&
    recoverHeadingDivider(context, item, badgeSourceBindings) === 'linked'
  )
    return 'heading-divider'
  return undefined
}
