import { once, pick, uniq } from 'es-toolkit'

import { generatedFrameOwner } from '@open-pencil/scene-graph/generated'
import { resolveNodeLayoutDirection } from '@open-pencil/scene-graph/text/direction'
import { computeLayout as computeBoxes, type LayoutNode } from '@open-pencil/taffy'

import {
  applyComputedLayout,
  type ComputeLayoutFn,
  laysOutOwnChildrenAlone,
  resizedSince
} from './layout/apply'
import {
  asLaidOutIn,
  fillKeepsSizeInHuggingParent,
  holdFillMinimum,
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
import { watchPlacementsAround } from './layout/moves'
import { sizeAutoResizingText } from './layout/text/auto-resize'
import { measuringTextOf } from './layout/text/measurement'
import { asTurnedInLayout, measureTurnedText } from './layout/turn/child'
export { sizeAutoResizingText } from './layout/text/auto-resize'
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
} from './layout/text/measurement'
import type { LayoutSizing, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  connectorRoute,
  connectorsAffectedBy,
  connectorSublayers,
  layoutConnector
} from '@open-pencil/scene-graph/connectors'
import { heldHugAxes, inLayoutFlow, layoutSizing } from '@open-pencil/scene-graph/layout'
import type { Size } from '@open-pencil/scene-graph/primitives'

import {
  alignCappedFill,
  applyMinMaxConstraints,
  applyLockedAspectRatio,
  configureAbsoluteChild,
  createLayoutNode,
  mapAlignSelf,
  mapGridTrack,
  parentSizedAcross,
  parentStretchedAxis,
  setLayoutPadding,
  turnedFrameGrownAxis
} from './layout/node'
import { fitShapeWithTextFrame } from './layout/shape-with-text'

export function computeLayout(graph: SceneGraph, frameId: string): void {
  graph.withLayoutMutations(() =>
    measuringTextOf(graph, () => computeLayoutInternal(graph, frameId))
  )
}

type SizeAlone = (child: SceneNode) => SceneNode

type LayoutPass = 'final' | 'turned-frame-resized-after-placing'

const sizedAlready: SizeAlone = (child) => child

function computeLayoutInternal(graph: SceneGraph, frameId: string): void {
  const sizeAlone: SizeAlone = (child) => sizedOnItsOwn(graph, child)
  layOutToTheFinalSizes(graph, frameId, sizeAlone, computeLayoutInternal)
}

function relayOutSizedAlone(graph: SceneGraph, frameId: string): void {
  layOutToTheFinalSizes(graph, frameId, sizedAlready, relayOutSizedAlone)
}

function layOutToTheFinalSizes(
  graph: SceneGraph,
  frameId: string,
  sizeAlone: SizeAlone,
  computeLayout: ComputeLayoutFn
): void {
  if (layOut(graph, frameId, sizeAlone, computeLayout) !== 'final') {
    layOut(graph, frameId, sizedAlready, computeLayout)
  }
}

function layOut(
  graph: SceneGraph,
  frameId: string,
  sizeAlone: SizeAlone,
  computeLayout: ComputeLayoutFn
): LayoutPass {
  const frame = graph.getNode(frameId)
  if (!frame || frame.layoutMode === 'NONE') return 'final'
  // A shape with text takes its size from its label before laying the label out in it.
  fitShapeWithTextFrame(graph, frame)

  const rootDirection = resolveComputedLayoutDirection(graph, frame)
  const root =
    frame.layoutMode === 'GRID'
      ? buildGridTree(graph, frame, rootDirection, sizeAlone)
      : buildFlexTree(graph, frame, rootDirection, sizeAlone)
  computeBoxes(root)
  let pass: LayoutPass = 'final'
  const relayOut: ComputeLayoutFn = (layoutGraph, id) => {
    const placed = layoutGraph.getNode(id)
    if (!placed) {
      return
    }
    const placedSize = pick(placed, ['width', 'height'])
    relayOutSizedAlone(layoutGraph, id)
    if (resizedSince(layoutGraph, id, placedSize)) {
      pass = 'turned-frame-resized-after-placing'
    }
  }
  applyComputedLayout(graph, frame, root, computeLayout, relayOut)
  return pass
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

/**
 * Lays out each scope's layers, then each auto layout around them once, the deepest first. An
 * imported instance keeps the layout its file saved unless `relaidInstances` names it.
 */
export function layOutScopesOnce(
  graph: SceneGraph,
  scopes: readonly string[],
  relaidInstances: ReadonlySet<string> = new Set()
): void {
  const depths = new Map<string, number>()
  for (const id of scopes) {
    computeSubtreeLayouts(graph, id, relaidInstances)
    const chain: SceneNode[] = []
    for (let node = graph.getNode(id); node?.parentId;) {
      const parent = graph.getNode(node.parentId)
      // An imported instance keeps the layout its file saved, so nothing above it moves either.
      if (!parent || (preservesImportedInstanceLayout(parent) && !relaidInstances.has(parent.id)))
        break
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
  graph.withLayoutMutations(() =>
    measuringTextOf(graph, () => {
      computeLayoutsBottomUp(graph, rootId, startBottomUpPass(relaidInstances))
      if (applyEffectiveGeneratedTextLayout(graph, rootId)) {
        computeLayoutsBottomUp(graph, rootId, startBottomUpPass(relaidInstances))
      }
      routeShownConnectors(graph, rootId)
    })
  )
}

/**
 * Routes each connector that has no route yet, as one read from a file that saved none, once its
 * label is measured, as FigJam routes such a connector when it opens. A saved route is kept,
 * unless it is an elbow's that runs through a layer it now goes around, as FigJam would not.
 */
export function routeShownConnectors(graph: SceneGraph, rootId: string): void {
  for (const { node } of graph.flattenTree(rootId)) {
    if (node.type !== 'CONNECTOR') continue
    const line = connectorSublayers(graph, node)?.line
    if (!line) continue
    const saved = (line.vectorNetwork?.vertices.length ?? 0) > 0
    if (saved && !connectorRoute(graph, node)?.around) continue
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
  let outsidePages = false
  for (const id of roots) {
    sizeAutoResizingText(graph, id)
    if (graph.pageOf(id) === null) outsidePages = true
  }
  const movedAround = outsidePages ? null : watchPlacementsAround(graph, roots)
  // Only the new layers and the auto layouts around them move, each laid out once; an imported
  // instance keeps the layout its file saved, as the page's own layout leaves it.
  const layout = () => {
    if (outsidePages) computeAllLayouts(graph)
    else graph.withLayoutMutations(() => layOutScopesOnce(graph, roots))
  }
  layout()
  // Layout gives wrapping text its width, which its height follows.
  if (roots.map((id) => sizeAutoResizingText(graph, id, true)).some(Boolean)) layout()
  // Connectors authored with the layers they join route once those layers are in place, and those
  // joining or beside a layer the layout moved route again, as laying out the whole page did.
  const moved = new Set([...roots, ...(movedAround?.() ?? [])])
  for (const connector of connectorsAffectedBy(graph, moved)) layoutConnector(graph, connector)
}

interface BottomUpPass {
  visited: Set<string>
  relaidInstances: ReadonlySet<string>
  sizesLaidOutBeforeParent: Map<string, Size>
}

function startBottomUpPass(relaidInstances: ReadonlySet<string>): BottomUpPass {
  return { visited: new Set(), relaidInstances, sizesLaidOutBeforeParent: new Map() }
}

function computeLayoutsBottomUp(graph: SceneGraph, nodeId: string, pass: BottomUpPass): void {
  const node = graph.getNode(nodeId)
  if (!node || pass.visited.has(nodeId)) {
    return
  }
  pass.visited.add(nodeId)

  for (const childId of node.childIds) {
    computeLayoutsBottomUp(graph, childId, pass)
  }

  const keepsSavedInstanceLayout =
    preservesImportedInstanceLayout(node) && !pass.relaidInstances.has(nodeId)
  if (node.layoutMode !== 'NONE' && !keepsSavedInstanceLayout) {
    const changedBefore = graph.layoutChangedInputCount
    layOutAfterItsChildren(graph, node, pass.sizesLaidOutBeforeParent)
    const settled = graph.layoutChangedInputCount === changedBefore
    if (settled && !inGridCell(graph, node)) {
      pass.sizesLaidOutBeforeParent.set(nodeId, pick(node, ['width', 'height']))
    }
  }
}

function inGridCell(graph: SceneGraph, node: SceneNode): boolean {
  return node.parentId !== null && graph.getNode(node.parentId)?.layoutMode === 'GRID'
}

function layOutAfterItsChildren(
  graph: SceneGraph,
  frame: SceneNode,
  sizesLaidOutBeforeParent: Map<string, Size>
): void {
  const laidOutAtThisSize = (id: string) => {
    const size = sizesLaidOutBeforeParent.get(id)
    if (size && !resizedSince(graph, id, size)) {
      return true
    }
    sizesLaidOutBeforeParent.delete(id)
    return false
  }
  const sizeAlone: SizeAlone = (child) => sizedOnItsOwn(graph, child)
  const layOutUnlessLaidOut: ComputeLayoutFn = (layoutGraph, id) => {
    if (!laidOutAtThisSize(id)) {
      computeLayoutInternal(layoutGraph, id)
    }
  }
  graph.withLayoutMutations(() =>
    measuringTextOf(graph, () =>
      layOutToTheFinalSizes(graph, frame.id, sizeAlone, layOutUnlessLaidOut)
    )
  )
  for (const childId of frame.childIds) {
    sizesLaidOutBeforeParent.delete(childId)
  }
}

function preservesImportedInstanceLayout(node: SceneNode): boolean {
  return node.type === 'INSTANCE' && node.source.format === 'fig'
}

function buildFlexTree(
  graph: SceneGraph,
  frame: SceneNode,
  inheritedDirection: 'LTR' | 'RTL',
  sizeAlone: SizeAlone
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
  const grownAxis = turnedFrameGrownAxis(graph, frame)
  if (grownAxis === 'width') {
    root.style.width = frame.width
  }
  if (grownAxis === 'height') {
    root.style.height = frame.height
  }
  const heldAxes = heldHugAxes(graph, frame)
  if (heldAxes.includes('width')) root.style.width = frame.width
  if (heldAxes.includes('height')) root.style.height = frame.height

  configureFlexContainer(root, frame, direction)
  insertFlexChildren(root, frame, graph, direction, sizeAlone)

  return root
}

function insertFlexChildren(
  parentNode: LayoutNode,
  parent: SceneNode,
  graph: SceneGraph,
  direction: 'LTR' | 'RTL',
  sizeAlone: SizeAlone
): void {
  const box = insertFlowBox(parentNode, parent)
  const flow: LayoutNode[] = []
  const sizedAcross = once(() => parentSizedAcross(graph, parent))
  for (const listed of graph.getChildren(parent.id)) {
    const node = sizeAlone(listed)
    const child = asLaidOutIn(graph, node, parent)
    const item = createLayoutNode()

    if (child.layoutPositioning === 'ABSOLUTE') {
      configureAbsoluteChild(item, child)
    } else if (!inLayoutFlow(child)) {
      item.style.display = 'none'
    } else {
      const laidOut = asTurnedInLayout(child, parent)
      configureInFlowChild(item, laidOut, parent, graph, direction, sizeAlone)
      measureTurnedText(item, child)
      holdFillMinimum(item, laidOut, parent)
      alignCappedFill(item, laidOut, parent, sizedAcross)
      flow.push(item)
    }

    box.append(item)
  }
  setFlowEdges(parentNode, box, parent, flow, direction)
}

function sizedOnItsOwn(graph: SceneGraph, child: SceneNode): SceneNode {
  if (!laysOutOwnChildrenAlone(child)) {
    return child
  }
  computeLayoutInternal(graph, child.id)
  return graph.getNode(child.id) ?? child
}

function configureInFlowChild(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  direction: 'LTR' | 'RTL',
  sizeAlone: SizeAlone
): void {
  if (child.layoutMode === 'GRID') {
    configureChildAsGrid(item, child, parent, graph, direction, sizeAlone)
  } else if (child.layoutMode !== 'NONE') {
    configureChildAsAutoLayout(item, child, parent, graph, direction, sizeAlone)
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
  sizeAlone: SizeAlone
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
    item.style.flexBasis = 0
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
      item.append(createGridChildNode(graph, sizeAlone(gc)))
    }
  }
}

function configureAutoLayoutChildSizing(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  widthSizing: LayoutSizing,
  heightSizing: LayoutSizing
): void {
  const isParentRow = parent.layoutMode === 'HORIZONTAL'
  const fixedDerivedMainAxis = isParentRow
    ? derivedMainAxisFitsParent(graph, parent, child, 'width')
    : derivedMainAxisFitsParent(graph, parent, child, 'height')

  if (isParentRow) {
    if (fixedDerivedMainAxis) item.style.width = child.derivedLayout?.width ?? child.width
    else setMainAxisSizing(item, 'width', widthSizing, child.width, child.layoutGrow)
    const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'height')
    setCrossAxisSizing(item, 'height', heightSizing, child.height, keepsSize)
    return
  }

  const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'width')
  setCrossAxisSizing(item, 'width', widthSizing, child.width, keepsSize)
  if (fixedDerivedMainAxis) item.style.height = child.derivedLayout?.height ?? child.height
  else setMainAxisSizing(item, 'height', heightSizing, child.height, child.layoutGrow)
}

function configureChildAsAutoLayout(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  inheritedDirection: 'LTR' | 'RTL',
  sizeAlone: SizeAlone
): void {
  const direction = resolveNodeLayoutDirection(child, inheritedDirection)
  const widthSizing = layoutSizing(graph, child, 'HORIZONTAL')
  const heightSizing = layoutSizing(graph, child, 'VERTICAL')

  configureAutoLayoutChildSizing(item, child, parent, graph, widthSizing, heightSizing)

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

  insertFlexChildren(item, child, graph, direction, sizeAlone)
}
