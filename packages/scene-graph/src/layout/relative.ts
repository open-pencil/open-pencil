import { resizedInPlace } from '../constraints'
import { dimension } from '../css/values'
import type { SceneGraph } from '../graph'
import type { Rect } from '../primitives'
import type { ConstrainedRect } from '../resize'
import type { LayoutSizing, RelativeBasis, RelativeSize, SceneNode } from '../types'
import { MAX_RELATIVE_PERCENT } from './limits'
import { layoutSizing, layoutSizingUpdates, type LayoutSizingAxis } from './sizing'
import { includedStrokeWeights } from './strokes'

/**
 * How a layer sizes along one axis as OpenPencil shows it: Figma's fixed, hug, or fill, or a
 * share of its parent or the viewport. Figma reads a relative axis as fixed at the size it last
 * laid out at, which is what a `.fig` file saves.
 */
export type AxisSizing = LayoutSizing | 'RELATIVE'

const RELATIVE_FIELD = {
  HORIZONTAL: 'relativeWidth',
  VERTICAL: 'relativeHeight'
} as const satisfies Record<LayoutSizingAxis, keyof SceneNode>

const SIZE_FIELD = { HORIZONTAL: 'width', VERTICAL: 'height' } as const

/** The node's relative size along `axis`, or null when it has a size of its own. */
export function relativeSizeOf(node: SceneNode, axis: LayoutSizingAxis): RelativeSize | null {
  return node[RELATIVE_FIELD[axis]]
}

/** The field that holds the relative size along `axis`. */
export function relativeSizeField(axis: LayoutSizingAxis): 'relativeWidth' | 'relativeHeight' {
  return RELATIVE_FIELD[axis]
}

/** Groups and booleans fit their layers, so a layer in one has no box to be a share of. */
const FITTED_PARENTS: ReadonlySet<SceneNode['type']> = new Set(['GROUP', 'BOOLEAN_OPERATION'])

function parentFrame(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent || parent.type === 'CANVAS' || parent.id === graph.rootId) return undefined
  return FITTED_PARENTS.has(parent.type) ? undefined : parent
}

/**
 * The viewport `vw` and `vh` measure a layer against: the top-level frame it is in, the layer
 * directly on its page, as a breakpoint frame is. A top-level layer is no share of itself.
 */
export function viewportOf(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const top = graph.closest(node.id, (candidate) => {
    const parent = candidate.parentId ? graph.getNode(candidate.parentId) : undefined
    return parent?.type === 'CANVAS'
  })
  return top && top.id !== node.id ? top : undefined
}

/** Whether a parent lays the node out in its flow, measuring `%` inside its padding. */
function inParentFlow(parent: SceneNode, node: SceneNode): boolean {
  return parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
}

/**
 * The parent's size along `axis` that `%` measures a child against, as CSS does: inside the
 * padding for a child in its flow, the whole box for one it places.
 */
export function parentBasisSize(parent: SceneNode, node: SceneNode, axis: LayoutSizingAxis) {
  const size = parent[SIZE_FIELD[axis]]
  if (!inParentFlow(parent, node)) return size
  const stroke = includedStrokeWeights(parent)
  const inset =
    axis === 'HORIZONTAL'
      ? parent.paddingLeft + parent.paddingRight + stroke.left + stroke.right
      : parent.paddingTop + parent.paddingBottom + stroke.top + stroke.bottom
  return Math.max(0, size - inset)
}

/** The size a relative size is a share of, or undefined when the layer has no such basis. */
export function relativeBasisSize(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis,
  basis: RelativeBasis
): number | undefined {
  if (basis === 'VIEWPORT') return viewportOf(graph, node)?.[SIZE_FIELD[axis]]
  const parent = parentFrame(graph, node)
  return parent ? parentBasisSize(parent, node, axis) : undefined
}

/** A relative size in pixels against the size it is a share of. */
export function resolveRelativeSize(size: RelativeSize, basisSize: number): number {
  return Math.max(0, (basisSize * size.percent) / 100)
}

/** Why a layer cannot take a relative size on this basis, or undefined when it can. */
export function relativeSizeError(
  graph: SceneGraph,
  node: SceneNode,
  basis: RelativeBasis
): string | undefined {
  if (basis === 'VIEWPORT')
    return viewportOf(graph, node) ? undefined : 'A top-level layer is its own viewport'
  return parentFrame(graph, node) ? undefined : 'A relative size needs a parent frame'
}

/** The node's sizing along `axis`, relative where it holds a relative size. */
export function axisSizing(graph: SceneGraph, node: SceneNode, axis: LayoutSizingAxis): AxisSizing {
  return relativeSizeOf(node, axis) ? 'RELATIVE' : layoutSizing(graph, node, axis)
}

/**
 * The fields that make the node a share of its basis along `axis`, sized to it now: the axis
 * stops hugging or filling, as for a fixed size, and keeps its size in pixels beside the share,
 * which layout updates as the basis resizes. A basis the layer has none of yields no updates.
 */
export function relativeSizeUpdates(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis,
  size: RelativeSize
): Partial<SceneNode> {
  const basisSize = relativeBasisSize(graph, node, axis, size.basis)
  if (basisSize === undefined) return {}
  const fixed = layoutSizing(graph, node, axis) === 'FIXED'
  return {
    ...(fixed ? {} : layoutSizingUpdates(graph, node, axis, 'FIXED')),
    [RELATIVE_FIELD[axis]]: { ...size },
    [SIZE_FIELD[axis]]: resolveRelativeSize(size, basisSize)
  }
}

/**
 * The fields that size the node along `axis` as `value`: Figma's sizing through
 * `layoutSizingUpdates`, which leaves a relative size behind, or a relative size on `basis`,
 * kept at its current share when it already has one there.
 */
export function axisSizingUpdates(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis,
  value: AxisSizing,
  basis: RelativeBasis = 'PARENT'
): Partial<SceneNode> {
  const current = relativeSizeOf(node, axis)
  if (value !== 'RELATIVE') {
    const updates = layoutSizingUpdates(graph, node, axis, value)
    return current ? { ...updates, [RELATIVE_FIELD[axis]]: null } : updates
  }
  if (current?.basis === basis) return {}
  const basisSize = relativeBasisSize(graph, node, axis, basis)
  if (basisSize === undefined) return {}
  // The share that keeps the layer at the size it has now, which it keeps as it is.
  const size = node[SIZE_FIELD[axis]]
  const share = Math.min(basisSize > 0 ? (size / basisSize) * 100 : 100, MAX_RELATIVE_PERCENT)
  return {
    ...relativeSizeUpdates(graph, node, axis, { percent: share, basis }),
    [SIZE_FIELD[axis]]: size
  }
}

/** The sizings this node accepts along `axis`, Figma's in its order, then relative. */
export function axisSizingOptions(
  graph: SceneGraph,
  node: SceneNode,
  figma: readonly LayoutSizing[]
): AxisSizing[] {
  const relative =
    relativeSizeError(graph, node, 'PARENT') === undefined ||
    relativeSizeError(graph, node, 'VIEWPORT') === undefined
  return relative ? [...figma, 'RELATIVE'] : [...figma]
}

/**
 * The size each of a layer's relative sizes gives it against its basis as it is now, for a layer
 * just made: layout keeps them as their bases resize.
 */
export function resolvedRelativeSizes(
  graph: SceneGraph,
  node: SceneNode
): Partial<Pick<SceneNode, 'width' | 'height'>> {
  const sized: Partial<Pick<SceneNode, 'width' | 'height'>> = {}
  for (const axis of ['HORIZONTAL', 'VERTICAL'] as const) {
    const relative = relativeSizeOf(node, axis)
    const basis = relative && relativeBasisSize(graph, node, axis, relative.basis)
    if (relative && basis !== undefined && basis !== null)
      sized[SIZE_FIELD[axis]] = resolveRelativeSize(relative, basis)
  }
  return sized
}

/**
 * A size written as CSS writes a share, such as `50%` of the parent or `100vw` of the viewport,
 * as a relative size along `axis`, or null for anything else: `vw` sizes only a width and `vh`
 * only a height.
 */
export function parseRelativeSize(value: string, axis: LayoutSizingAxis): RelativeSize | null {
  const parsed = dimension(value.trim())
  if (!parsed || parsed.number < 0 || parsed.number > MAX_RELATIVE_PERCENT) return null
  const { number: percent, unit } = parsed
  if (unit === '%') return { percent, basis: 'PARENT' }
  const viewportUnit = axis === 'HORIZONTAL' ? 'vw' : 'vh'
  return unit === viewportUnit ? { percent, basis: 'VIEWPORT' } : null
}

/**
 * A placed child with a relative size takes its share of the parent's new box, or of the
 * viewport's when that resized, keeping the edge or centre its constraint pins. A share of a
 * viewport that kept its size, `viewportAfter` left out, keeps the size its constraint gave it.
 */
export function relativeChildRect(
  child: SceneNode,
  rect: ConstrainedRect,
  parentAfter: Pick<Rect, 'width' | 'height'>,
  viewportAfter: Pick<Rect, 'width' | 'height'> | null
): ConstrainedRect {
  const axes = [
    ['width', 'x', child.relativeWidth, child.horizontalConstraint],
    ['height', 'y', child.relativeHeight, child.verticalConstraint]
  ] as const
  const placed: ConstrainedRect = { ...rect }
  for (const [size, at, relative, constraint] of axes) {
    if (!relative) continue
    const basis = relative.basis === 'VIEWPORT' ? viewportAfter?.[size] : parentAfter[size]
    if (basis === undefined) continue
    const axis = resizedInPlace(
      { position: placed[at], size: placed[size] },
      resolveRelativeSize(relative, basis),
      constraint
    )
    placed[at] = axis.position
    placed[size] = axis.size
  }
  return placed
}
