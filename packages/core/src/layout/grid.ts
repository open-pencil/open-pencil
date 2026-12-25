import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { gridTracks, isEmptyBoolean, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import { resolveNodeLayoutDirection } from '@open-pencil/scene-graph/text/direction'
import type { LayoutNode, Style } from '@open-pencil/taffy'

import { holdFillMinimum } from './axis-sizing'
import {
  applyMinMaxConstraints,
  applyRelativeSize,
  atObliqueShares,
  configureAbsoluteChild,
  createLayoutNode,
  mapGridTrack,
  setLayoutPadding
} from './node'
import { asTurnedInCell } from './turn/child'

const CELL_ALIGN = {
  AUTO: undefined,
  MIN: 'start',
  CENTER: 'center',
  MAX: 'end'
} as const satisfies Record<SceneNode['gridChildVerticalAlign'], Style['alignSelf']>

/** Gives a layout node the tracks and gaps of the grid `node`, rows it keeps automatically too. */
export function setGridTracks(layoutNode: LayoutNode, graph: SceneGraph, node: SceneNode): void {
  const rows =
    node.gridAutoTracks === 'ROWS' ? gridTracks(graph, node, 'row') : node.gridTemplateRows
  if (node.gridTemplateColumns.length > 0)
    layoutNode.style.gridTemplateColumns = node.gridTemplateColumns.map(mapGridTrack)
  if (rows.length > 0) layoutNode.style.gridTemplateRows = rows.map(mapGridTrack)
  layoutNode.style.columnGap = node.gridColumnGap
  layoutNode.style.rowGap = node.gridRowGap
}

function configureAsGrid(
  layoutNode: LayoutNode,
  graph: SceneGraph,
  node: SceneNode,
  direction: Exclude<SceneNode['layoutDirection'], 'AUTO'>
): void {
  layoutNode.style.display = 'grid'
  layoutNode.style.direction = direction === 'RTL' ? 'rtl' : 'ltr'
  layoutNode.style.width = node.width
  if (node.gridTemplateRows.length > 0 || node.height > 0) {
    layoutNode.style.height = node.height
  }

  setGridTracks(layoutNode, graph, node)

  setLayoutPadding(layoutNode, node)
}

export function createGridChildNode(graph: SceneGraph, child: SceneNode): LayoutNode {
  const item = createLayoutNode()
  if (!child.visible || isEmptyBoolean(child)) {
    item.style.display = 'none'
  } else {
    // Each axis fills its cell on its own, as in Figma: grow for width, stretch for height.
    const parent = child.parentId ? graph.getNode(child.parentId) : undefined
    const pos = child.gridPosition
    if (pos) {
      // A grid that flows its layers takes only their spans.
      const flows = parent?.gridItemsPositioning === 'ROW_AUTO_FLOW'
      item.style.gridColumn = { start: flows ? 'auto' : pos.column, span: pos.columnSpan }
      item.style.gridRow = { start: flows ? 'auto' : pos.row, span: pos.rowSpan }
    }
    const cell = asTurnedInCell(atObliqueShares(item, graph, child))
    if (layoutSizingInParent(parent, cell, 'HORIZONTAL') === 'FILL') {
      item.style.justifySelf = 'stretch'
    } else {
      item.style.width = cell.width
      item.style.justifySelf = CELL_ALIGN[child.gridChildHorizontalAlign]
    }
    if (layoutSizingInParent(parent, cell, 'VERTICAL') === 'FILL') {
      item.style.alignSelf = 'stretch'
    } else {
      item.style.height = cell.height
      item.style.alignSelf = CELL_ALIGN[child.gridChildVerticalAlign]
    }
    applyRelativeSize(item, graph, child)
    if (parent) {
      holdFillMinimum(item, cell, parent)
    }
    // In a grid cell the layer's own minimum takes the place of the 1 px Fill keeps, even a
    // smaller one, as Figma lays it out.
    applyMinMaxConstraints(item, cell)
  }
  return item
}

export function buildGridTree(
  graph: SceneGraph,
  frame: SceneNode,
  inheritedDirection: 'LTR' | 'RTL',
  sizedOnItsOwn: (child: SceneNode) => SceneNode
): LayoutNode {
  const root = createLayoutNode()
  const direction = resolveNodeLayoutDirection(frame, inheritedDirection)
  configureAsGrid(root, graph, frame, direction)

  const children = graph.getChildren(frame.id)
  for (const listed of children) {
    const child = sizedOnItsOwn(listed)
    if (child.layoutPositioning === 'ABSOLUTE') {
      const item = createLayoutNode()
      configureAbsoluteChild(item, child)
      root.append(item)
    } else {
      const item = createGridChildNode(graph, child)
      if (
        child.layoutMode === 'GRID' ||
        child.layoutMode === 'HORIZONTAL' ||
        child.layoutMode === 'VERTICAL'
      ) {
        const childDirection = resolveNodeLayoutDirection(child, direction)
        item.style.direction = childDirection === 'RTL' ? 'rtl' : 'ltr'
      }
      root.append(item)
    }
  }

  return root
}
