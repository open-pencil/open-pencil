import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isEmptyBoolean, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import { resolveNodeLayoutDirection } from '@open-pencil/scene-graph/text/direction'
import type { LayoutNode } from '@open-pencil/taffy'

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

function configureAsGrid(
  layoutNode: LayoutNode,
  node: SceneNode,
  direction: Exclude<SceneNode['layoutDirection'], 'AUTO'>
): void {
  layoutNode.style.display = 'grid'
  layoutNode.style.direction = direction === 'RTL' ? 'rtl' : 'ltr'
  layoutNode.style.width = node.width
  if (node.gridTemplateRows.length > 0 || node.height > 0) {
    layoutNode.style.height = node.height
  }

  if (node.gridTemplateColumns.length > 0) {
    layoutNode.style.gridTemplateColumns = node.gridTemplateColumns.map(mapGridTrack)
  }
  if (node.gridTemplateRows.length > 0) {
    layoutNode.style.gridTemplateRows = node.gridTemplateRows.map(mapGridTrack)
  }

  layoutNode.style.columnGap = node.gridColumnGap
  layoutNode.style.rowGap = node.gridRowGap

  setLayoutPadding(layoutNode, node)
}

export function createGridChildNode(graph: SceneGraph, child: SceneNode): LayoutNode {
  const item = createLayoutNode()
  if (!child.visible || isEmptyBoolean(child)) {
    item.style.display = 'none'
  } else {
    const pos = child.gridPosition
    if (pos) {
      item.style.gridColumn = { start: pos.column, span: pos.columnSpan }
      item.style.gridRow = { start: pos.row, span: pos.rowSpan }
    }
    // Each axis fills its cell on its own, as in Figma: grow for width, stretch for height.
    const parent = child.parentId ? graph.getNode(child.parentId) : undefined
    const cell = asTurnedInCell(atObliqueShares(item, graph, child))
    if (layoutSizingInParent(parent, cell, 'HORIZONTAL') === 'FILL') {
      item.style.justifySelf = 'stretch'
    } else {
      item.style.width = cell.width
    }
    if (layoutSizingInParent(parent, cell, 'VERTICAL') === 'FILL') {
      item.style.alignSelf = 'stretch'
    } else {
      item.style.height = cell.height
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
  configureAsGrid(root, frame, direction)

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
