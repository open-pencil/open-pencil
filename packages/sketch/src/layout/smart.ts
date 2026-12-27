import type { SceneNode } from '@open-pencil/scene-graph'

import { lookup } from '../enums'
import { count, type Build } from '../fields'
import type { FileFormat } from '../model'

type AxisMode = 'HORIZONTAL' | 'VERTICAL'

const AXES = { 0: 'HORIZONTAL', 1: 'VERTICAL' } as const satisfies Record<
  FileFormat.InferredLayoutAxis,
  AxisMode
>

/** How close two coordinates are taken as one; Sketch saves positions such as 4.66e-12 for 0. */
const SAME = 0.01

const same = (a: number, b: number) => Math.abs(a - b) <= SAME

/** A layer's extent along and across a layout's axis. */
interface Extent {
  start: number
  length: number
  across: number
  breadth: number
}

function extent(node: SceneNode, horizontal: boolean): Extent {
  return horizontal
    ? { start: node.x, length: node.width, across: node.y, breadth: node.height }
    : { start: node.y, length: node.height, across: node.x, breadth: node.width }
}

type SelfAlign = SceneNode['layoutAlignSelf']

/** Space across the axis, before and after the flow's layers. */
interface Across {
  start: number
  end: number
}

/**
 * Where a layer sits across the axis within `padding`: at the start, the centre, or the end, if at
 * one of them.
 */
function alignment(layer: Extent, breadth: number, padding: Across): SelfAlign | null {
  const after = breadth - layer.across - layer.breadth
  if (same(layer.across, padding.start)) return 'MIN'
  if (same(after, padding.end)) return 'MAX'
  if (same(layer.across - padding.start, after - padding.end)) return 'CENTER'
  return null
}

/** The auto layout a Smart Layout group's layers already sit in, or null where none matches. */
interface Plan {
  flow: { node: SceneNode; align: SelfAlign }[]
  /** Layers out of the flow below and above it, which keep their place; they span the group or are hidden. */
  below: SceneNode[]
  above: SceneNode[]
  gap: number
  before: number
  after: number
  across: Across
}

/**
 * The auto layout that puts a Smart Layout group's layers where they are. Smart Layout moves the
 * layers after one that grows by as much as it grew and stretches the layers that span the group
 * as their resizing settings say, so it matches auto layout when the other layers sit in one row
 * with one gap and each at the start, centre, or end across it, inside the least space beside them
 * there. Layers that span the group leave
 * the flow and keep their resizing settings. The flow's layers are listed in the row's order,
 * which changes nothing drawn only while the layers out of it are all below or all above them.
 */
function plan(graph: Build['graph'], group: SceneNode, horizontal: boolean): Plan | null {
  const size = extent(group, horizontal)
  const children = graph.getChildren(group.id)
  const spans = (node: SceneNode) => {
    const own = extent(node, horizontal)
    return same(own.start, 0) && same(own.length, size.length)
  }
  const inFlow = (node: SceneNode) => node.visible && !spans(node)
  const flowNodes = children.filter(inFlow)
  if (flowNodes.length === 0 || flowNodes.some((node) => node.rotation !== 0)) return null

  const firstFlow = children.findIndex(inFlow)
  const lastFlow = children.findLastIndex(inFlow)
  if (children.slice(firstFlow, lastFlow + 1).some((node) => !inFlow(node))) return null

  const sorted = flowNodes
    .map((node) => ({ node, extent: extent(node, horizontal) }))
    .sort((a, b) => a.extent.start - b.extent.start)
  const gaps = sorted
    .slice(1)
    .map(
      (entry, index) =>
        entry.extent.start - sorted[index].extent.start - sorted[index].extent.length
    )
  const gap = gaps.at(0) ?? 0
  if (gaps.some((each) => each < -SAME || !same(each, gap))) return null

  const first = sorted[0].extent
  const last = sorted[sorted.length - 1].extent
  const before = first.start
  const after = size.length - last.start - last.length
  if (before < -SAME || after < -SAME) return null

  // Across the axis, the flow is padded by the least space beside its layers.
  const across: Across = { start: Number.POSITIVE_INFINITY, end: Number.POSITIVE_INFINITY }
  for (const { extent: own } of sorted) {
    across.start = Math.min(across.start, Math.max(0, own.across))
    across.end = Math.min(across.end, Math.max(0, size.breadth - own.across - own.breadth))
  }
  const flow: Plan['flow'] = []
  for (const entry of sorted) {
    const align = alignment(entry.extent, size.breadth, across)
    if (!align) return null
    flow.push({ node: entry.node, align })
  }
  return {
    flow,
    below: children.slice(0, firstFlow),
    above: children.slice(lastFlow + 1),
    gap: Math.max(gap, 0),
    before: Math.max(before, 0),
    after: Math.max(after, 0),
    across
  }
}

/**
 * Lays a Smart Layout group out as auto layout where that puts every layer where Sketch has it:
 * along the axis it hugs its layers, across it keeps its size, and its minimum size stays. A group
 * auto layout cannot match keeps its layers where they are, and is counted.
 */
export function applySmartLayout(
  build: Build,
  group: SceneNode,
  layout: FileFormat.InferredGroupLayout
): void {
  const mode = lookup<FileFormat.InferredLayoutAxis, AxisMode>(AXES, layout.axis, 'HORIZONTAL')
  const horizontal = mode === 'HORIZONTAL'
  const found = plan(build.graph, group, horizontal)
  if (!found) {
    count(build, 'Smart Layout auto layout cannot match')
    return
  }
  const { graph } = build
  const order = [...found.below, ...found.flow.map((entry) => entry.node), ...found.above]
  order.forEach((node, index) => graph.insertChildAt(node.id, group.id, index))
  for (const { node, align } of found.flow) graph.updateNode(node.id, { layoutAlignSelf: align })
  for (const node of [...found.below, ...found.above]) {
    graph.updateNode(node.id, { layoutPositioning: 'ABSOLUTE' })
  }

  // Sketch saves 0 for a group with no minimum.
  const minimum = layout.minSize !== undefined && layout.minSize > 0 ? layout.minSize : null
  const fields: Partial<SceneNode> = {
    layoutMode: mode,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'MIN',
    itemSpacing: found.gap,
    paddingLeft: horizontal ? found.before : found.across.start,
    paddingRight: horizontal ? found.after : found.across.end,
    paddingTop: horizontal ? found.across.start : found.before,
    paddingBottom: horizontal ? found.across.end : found.after
  }
  if (horizontal) fields.minWidth = minimum
  else fields.minHeight = minimum
  graph.updateNode(group.id, fields)
}
