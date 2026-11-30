import { once, uniq } from 'es-toolkit'

import { generatedFrameOwner } from '@open-pencil/scene-graph/generated'
import { resolveNodeLayoutDirection } from '@open-pencil/scene-graph/text/direction'
import { computeLayout as computeBoxes, type LayoutNode } from '@open-pencil/taffy'

import { applyComputedLayout } from './layout/apply'
import {
  asLaidOutIn,
  fillKeepsSizeInHuggingParent,
  ownAxisSizing,
  setCrossAxisSizing,
  setMainAxisSizing
} from './layout/axis-sizing'
import { usesDetachedDerivedLayout } from './layout/derived'
import { applyEffectiveGeneratedTextLayout } from './layout/effective-generated-text'
import { derivedMainAxisFitsParent } from './layout/fills-parent'
import { insertFlowBox, setFlexFlow, setFlowEdges } from './layout/flow-edges'
import { buildGridTree, createGridChildNode } from './layout/grid'
import { configureChildAsLeaf } from './layout/leaf'
import { sizeAutoResizingText } from './layout/text-auto-resize'
export { sizeAutoResizingText } from './layout/text-auto-resize'
export {
  flowGaps,
  gapTick,
  PADDING_SIDES,
  paddingOf,
  paddingRect,
  paddingTick,
  type FlowGap,
  type PaddingSide
} from './layout/spacing-marks'
export {
  estimateTextSize,
  autoLineHeight,
  getTextMeasurer,
  installTextBaselineMeasurer,
  installTextMeasurer,
  setTextMeasurer,
  withTextBaselineMeasurer,
  type TextBaselineMeasurer,
  type TextMeasurer
} from './layout/text-measurement'
import type { LayoutSizing, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { connectorSublayers, layoutConnector } from '@open-pencil/scene-graph/connectors'
import { heldHugAxes, inLayoutFlow, layoutSizing } from '@open-pencil/scene-graph/layout'

import {
  alignCappedFill,
  applyMinMaxConstraints,
  applyLockedAspectRatio,
  configureAbsoluteChild,
  createLayoutNode,
  layoutPadding,
  mapAlignSelf,
  mapGridTrack,
  parentSizedAcross,
  parentStretchedAxis,
  setLayoutPadding
} from './layout/node'
import { fitShapeWithTextFrame } from './layout/shape-with-text'

export function computeLayout(graph: SceneGraph, frameId: string): void {
  graph.withLayoutMutations(() => computeLayoutInternal(graph, frameId))
}

function computeLayoutInternal(graph: SceneGraph, frameId: string): void {
  const frame = graph.getNode(frameId)
  if (!frame || frame.layoutMode === 'NONE') return
  // A shape with text takes its size from its label before laying the label out in it.
  fitShapeWithTextFrame(graph, frame)

  const rootDirection = resolveComputedLayoutDirection(graph, frame)
  const root =
    frame.layoutMode === 'GRID'
      ? buildGridTree(graph, frame, rootDirection)
      : buildFlexTree(graph, frame, rootDirection)
  computeBoxes(root)
  applyComputedLayout(graph, frame, root, computeLayoutInternal)
}
function resolveComputedLayoutDirection(
  graph: SceneGraph,
  node: Pick<SceneNode, 'layoutDirection' | 'parentId'>
): 'LTR' | 'RTL' {
  const parent = node.parentId ? graph.getNode(node.parentId) : null
  const inheritedDirection = parent ? resolveComputedLayoutDirection(graph, parent) : 'LTR'
  return resolveNodeLayoutDirection(node, inheritedDirection)
}

export function computeAllLayouts(graph: SceneGraph, scopeId?: string): void {
  computeSubtreeLayouts(graph, scopeId ?? graph.rootId, new Set())
}

/** Lays out `id` and the layers inside it, then each auto layout around it, which its size moves. */
export function computeLayoutsAround(graph: SceneGraph, id: string): void {
  const node = graph.getNode(id)
  if (!node) return
  computeAllLayouts(graph, id)
  let parent = node.parentId ? graph.getNode(node.parentId) : undefined
  while (parent) {
    if (parent.layoutMode !== 'NONE') computeLayout(graph, parent.id)
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  }
}

/**
 * Lays text out again once its fonts are prepared, since text whose fonts were not keeps the size
 * it had. Layout measures text only in auto layout, so text that sizes itself is measured here,
 * unless it keeps the glyphs its file saved, whose size is the file's; then the frames around it
 * and the sticky note, shape, or connector it names are laid out, by `layOutAround` when given.
 * Without it, each frame is laid out once however many of the texts it holds, and an imported
 * instance keeps its saved layout, as a document's own layout leaves it.
 */
export function layOutPreparedText(
  graph: SceneGraph,
  ids: Iterable<string>,
  layOutAround?: (id: string) => void
): void {
  const scopes: string[] = []
  for (const id of ids) {
    const node = graph.getNode(id)
    if (!node) continue
    if (!node.derivedTextGlyphs?.length) sizeAutoResizingText(graph, id)
    scopes.push(id)
    const owner = generatedFrameOwner(graph, node)
    if (owner) scopes.push(owner.id)
    if (layOutAround) for (const scope of scopes.splice(0)) layOutAround(scope)
  }
  if (scopes.length > 0) graph.withLayoutMutations(() => layOutScopesOnce(graph, uniq(scopes)))
}

/** Lays out each scope's layers, then each auto layout around them once, the deepest first. */
function layOutScopesOnce(graph: SceneGraph, scopes: readonly string[]): void {
  const depths = new Map<string, number>()
  for (const id of scopes) {
    computeAllLayouts(graph, id)
    const chain: SceneNode[] = []
    for (let node = graph.getNode(id); node?.parentId;) {
      const parent = graph.getNode(node.parentId)
      // An imported instance keeps the layout its file saved, so nothing above it moves either.
      if (!parent || preservesImportedInstanceLayout(parent)) break
      chain.push(parent)
      node = parent
    }
    for (const parent of chain) {
      if (parent.layoutMode !== 'NONE' && !depths.has(parent.id))
        depths.set(parent.id, depthOf(graph, parent))
    }
  }
  const frames = [...depths].sort(([, a], [, b]) => b - a).map(([id]) => id)
  for (const id of frames) computeLayout(graph, id)
}

function depthOf(graph: SceneGraph, node: SceneNode): number {
  let depth = 0
  for (let parentId = node.parentId; parentId; parentId = graph.getNode(parentId)?.parentId ?? null)
    depth++
  return depth
}

export function computeSubtreeLayouts(
  graph: SceneGraph,
  rootId: string,
  relaidInstances: ReadonlySet<string>
): void {
  graph.withLayoutMutations(() => {
    computeLayoutsBottomUp(graph, rootId, new Set(), relaidInstances)
    if (applyEffectiveGeneratedTextLayout(graph, rootId)) {
      computeLayoutsBottomUp(graph, rootId, new Set(), relaidInstances)
    }
    routeUnroutedConnectors(graph, rootId)
  })
}

/**
 * Routes each connector that has no route yet, as one read from a file that saved none, once its
 * label is measured, as FigJam routes such a connector when it opens. A saved route is kept.
 */
export function routeUnroutedConnectors(graph: SceneGraph, rootId: string): void {
  for (const { node } of graph.flattenTree(rootId)) {
    if (node.type !== 'CONNECTOR') continue
    const line = connectorSublayers(graph, node)?.line
    if (!line || (line.vectorNetwork?.vertices.length ?? 0) > 0) continue
    sizeAutoResizingText(graph, node.id)
    layoutConnector(graph, node)
  }
}

/**
 * Gives content an author wrote, such as design JSX, HTML, or a `.pen` file, the sizes and
 * positions its layout implies, which the source does not store, measuring its text first.
 * Documents that store their geometry, such as `.fig` files, keep theirs and do not come here.
 */
export function layoutAuthoredNodes(graph: SceneGraph, rootIds: Iterable<string>): void {
  const roots = [...rootIds]
  const pageIds = new Set<string>()
  let outsidePages = false
  for (const id of roots) {
    sizeAutoResizingText(graph, id)
    const page = graph.pageOf(id)
    if (page !== null) pageIds.add(page)
    else outsidePages = true
  }
  const layout = () => {
    if (outsidePages) computeAllLayouts(graph)
    else for (const pageId of pageIds) computeAllLayouts(graph, pageId)
  }
  layout()
  // Layout gives wrapping text its width, which its height follows.
  if (roots.map((id) => sizeAutoResizingText(graph, id, true)).some(Boolean)) layout()
  // Connectors authored with the layers they join route once those layers are in place.
  for (const id of roots) {
    for (const { node } of graph.flattenTree(id)) {
      if (node.type === 'CONNECTOR') layoutConnector(graph, node)
    }
  }
}

function computeLayoutsBottomUp(
  graph: SceneGraph,
  nodeId: string,
  visited: Set<string>,
  relaidInstances: ReadonlySet<string>
): void {
  const node = graph.getNode(nodeId)
  if (!node || visited.has(nodeId)) return
  visited.add(nodeId)

  for (const childId of node.childIds) {
    computeLayoutsBottomUp(graph, childId, visited, relaidInstances)
  }

  const keepsSavedInstanceLayout =
    preservesImportedInstanceLayout(node) && !relaidInstances.has(nodeId)
  if (node.layoutMode !== 'NONE' && !keepsSavedInstanceLayout) {
    computeLayout(graph, nodeId)
  }
}

function preservesImportedInstanceLayout(node: SceneNode): boolean {
  return node.type === 'INSTANCE' && node.source.format === 'fig'
}

function buildFlexTree(
  graph: SceneGraph,
  frame: SceneNode,
  inheritedDirection: 'LTR' | 'RTL'
): LayoutNode {
  const root = createLayoutNode()
  const direction = resolveNodeLayoutDirection(frame, inheritedDirection)

  if (frame.primaryAxisSizing === 'FIXED') {
    if (frame.layoutMode === 'HORIZONTAL') root.style.width = frame.width
    else root.style.height = frame.height
  }
  if (frame.counterAxisSizing === 'FIXED') {
    if (frame.layoutMode === 'HORIZONTAL') root.style.height = frame.height
    else root.style.width = frame.width
  }
  // Laid out on its own, a frame its parent stretches keeps the size the parent gave it on
  // that axis, so its content aligns within that size rather than within a hug.
  const stretchedAxis = parentStretchedAxis(graph, frame)
  if (stretchedAxis === 'width') root.style.width = frame.width
  if (stretchedAxis === 'height') root.style.height = frame.height
  const heldAxes = heldHugAxes(graph, frame)
  if (heldAxes.includes('width')) root.style.width = frame.width
  if (heldAxes.includes('height')) root.style.height = frame.height

  configureFlexContainer(root, frame, direction)
  insertFlexChildren(root, frame, graph, direction)

  return root
}

function insertFlexChildren(
  parentNode: LayoutNode,
  parent: SceneNode,
  graph: SceneGraph,
  direction: 'LTR' | 'RTL'
): void {
  const box = insertFlowBox(parentNode, parent)
  const flow: LayoutNode[] = []
  const sizedAcross = once(() => parentSizedAcross(graph, parent))
  const children = graph.getChildren(parent.id).map((node) => asLaidOutIn(graph, node, parent))
  const flexBasisUnit = fillBasisUnit(children, parent)
  for (const child of children) {
    const item = createLayoutNode()

    if (child.layoutPositioning === 'ABSOLUTE') {
      configureAbsoluteChild(item, child)
    } else if (!inLayoutFlow(child)) {
      item.style.display = 'none'
    } else {
      configureInFlowChild(item, child, parent, graph, direction, flexBasisUnit)
      alignCappedFill(item, child, parent, sizedAcross)
      flow.push(item)
    }

    box.append(item)
  }
  setFlowEdges(parentNode, box, parent, flow, direction)
}

/**
 * The flex basis one unit of Fill takes in this container: the largest main-axis padding
 * per unit of grow among the container's growing auto-layout children. Taffy, like Yoga and
 * CSS, does not let a flex basis drop below a node's padding, so growing siblings from a
 * zero basis split unevenly whenever their paddings differ: the padding is added on top of
 * the equal share. Starting every growing child from a basis proportional to its grow, at
 * least as large as its own padding, puts them on the same footing, so equal grow splits
 * equally and unequal grow keeps its ratio.
 */
function fillBasisUnit(children: readonly SceneNode[], parent: SceneNode): number {
  const isRow = parent.layoutMode === 'HORIZONTAL'
  let unit = 0
  for (const child of children) {
    if (child.layoutGrow <= 0 || child.layoutMode === 'NONE') continue
    if (!child.visible || child.layoutPositioning === 'ABSOLUTE') continue
    const padding = layoutPadding(child)
    const main = isRow ? padding.left + padding.right : padding.top + padding.bottom
    unit = Math.max(unit, main / child.layoutGrow)
  }
  return unit
}

function configureInFlowChild(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  direction: 'LTR' | 'RTL',
  flexBasisUnit: number
): void {
  if (child.layoutMode === 'GRID') {
    configureChildAsGrid(item, child, parent, graph, direction, flexBasisUnit)
  } else if (child.layoutMode !== 'NONE') {
    configureChildAsAutoLayout(item, child, parent, graph, direction, flexBasisUnit)
  } else {
    configureChildAsLeaf(item, child, parent, graph)
  }
}

function configureFlexContainer(
  layoutNode: LayoutNode,
  node: SceneNode,
  direction: Exclude<SceneNode['layoutDirection'], 'AUTO'>
): void {
  layoutNode.style.direction = direction === 'RTL' ? 'rtl' : 'ltr'
  setFlexFlow(layoutNode, node)
  if (node.clipsContent) layoutNode.style.overflow = 'hidden'
  setLayoutPadding(layoutNode, node)
  applyMinMaxConstraints(layoutNode, node)
}

function configureChildAsGrid(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  inheritedDirection: 'LTR' | 'RTL',
  flexBasisUnit: number
): void {
  const direction = resolveNodeLayoutDirection(child, inheritedDirection)
  item.style.display = 'grid'
  item.style.direction = direction === 'RTL' ? 'rtl' : 'ltr'

  if (child.gridTemplateColumns.length > 0) {
    item.style.gridTemplateColumns = child.gridTemplateColumns.map(mapGridTrack)
  }
  if (child.gridTemplateRows.length > 0) {
    item.style.gridTemplateRows = child.gridTemplateRows.map(mapGridTrack)
  }

  item.style.columnGap = child.gridColumnGap
  item.style.rowGap = child.gridRowGap

  setLayoutPadding(item, child)

  const isParentRow = parent.layoutMode === 'HORIZONTAL'
  const selfOverride = child.layoutAlignSelf !== 'AUTO'
  const stretchCross = selfOverride
    ? child.layoutAlignSelf === 'STRETCH'
    : parent.counterAxisAlign === 'STRETCH'

  if (child.layoutGrow > 0) {
    item.style.flexGrow = child.layoutGrow
    item.style.flexShrink = 1
    item.style.flexBasis = child.layoutGrow * flexBasisUnit
    if (!stretchCross) {
      if (isParentRow) item.style.height = child.height
      else item.style.width = child.width
    }
  } else {
    if (isParentRow) {
      item.style.width = child.width
      if (!stretchCross) item.style.height = child.height
    } else {
      if (child.gridTemplateRows.length > 0) item.style.height = child.height
      if (!stretchCross) item.style.width = child.width
    }
  }

  const selfAlign = mapAlignSelf(child.layoutAlignSelf)
  if (selfAlign != null) item.style.alignSelf = selfAlign

  applyLockedAspectRatio(item, child, parent)
  applyMinMaxConstraints(item, child)

  const grandchildren = graph.getChildren(child.id)
  for (const gc of grandchildren) {
    if (gc.layoutPositioning === 'ABSOLUTE') {
      const grandchild = createLayoutNode()
      configureAbsoluteChild(grandchild, gc)
      item.append(grandchild)
    } else {
      item.append(createGridChildNode(graph, gc))
    }
  }
}

function configureAutoLayoutChildSizing(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  widthSizing: LayoutSizing,
  heightSizing: LayoutSizing,
  flexBasisUnit: number
): void {
  const isParentRow = parent.layoutMode === 'HORIZONTAL'
  const fixedDerivedMainAxis = isParentRow
    ? derivedMainAxisFitsParent(graph, parent, child, 'width')
    : derivedMainAxisFitsParent(graph, parent, child, 'height')

  if (isParentRow) {
    if (fixedDerivedMainAxis) item.style.width = child.derivedLayout?.width ?? child.width
    else setMainAxisSizing(item, 'width', widthSizing, child.width, child.layoutGrow, flexBasisUnit)
    const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'height')
    setCrossAxisSizing(item, 'height', heightSizing, child.height, keepsSize)
    return
  }

  const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'width')
  setCrossAxisSizing(item, 'width', widthSizing, child.width, keepsSize)
  if (fixedDerivedMainAxis) item.style.height = child.derivedLayout?.height ?? child.height
  else
    setMainAxisSizing(item, 'height', heightSizing, child.height, child.layoutGrow, flexBasisUnit)
}

function configureChildAsAutoLayout(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  inheritedDirection: 'LTR' | 'RTL',
  flexBasisUnit: number
): void {
  const direction = resolveNodeLayoutDirection(child, inheritedDirection)
  const widthSizing = layoutSizing(graph, child, 'HORIZONTAL')
  const heightSizing = layoutSizing(graph, child, 'VERTICAL')

  configureAutoLayoutChildSizing(
    item,
    child,
    parent,
    graph,
    widthSizing,
    heightSizing,
    flexBasisUnit
  )

  const selfAlign = mapAlignSelf(child.layoutAlignSelf)
  if (selfAlign != null) item.style.alignSelf = selfAlign
  applyLockedAspectRatio(item, child, parent)

  if (usesDetachedDerivedLayout(graph, child)) {
    // The imported size is what the child's own hug produced, whether or not it also fills.
    const derived = child.derivedLayout
    if (ownAxisSizing(child, 'width') === 'HUG') item.style.width = derived?.width ?? child.width
    if (ownAxisSizing(child, 'height') === 'HUG') {
      item.style.height = derived?.height ?? child.height
    }
    applyMinMaxConstraints(item, child)
    return
  }

  configureFlexContainer(item, child, direction)
  const heldAxes = heldHugAxes(graph, child)
  if (heldAxes.includes('width') && widthSizing === 'HUG') item.style.width = child.width
  if (heldAxes.includes('height') && heightSizing === 'HUG') item.style.height = child.height

  insertFlexChildren(item, child, graph, direction)
}
