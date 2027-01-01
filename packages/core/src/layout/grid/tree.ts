import { once } from 'es-toolkit/function'
import { sumBy } from 'es-toolkit/math'

import type { GridPosition, GridTrack, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { inLayoutFlow, isEmptyBoolean, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import { resolveNodeLayoutDirection } from '@open-pencil/scene-graph/text/direction'
import {
  computeLayout,
  LayoutNode,
  type GridTrack as LayoutTrack,
  type Style
} from '@open-pencil/taffy'

import { holdFillMinimum } from '#core/layout/axis-sizing'
import {
  applyMinMaxConstraints,
  applyRelativeSize,
  atObliqueShares,
  configureAbsoluteChild,
  createLayoutNode,
  setLayoutPadding
} from '#core/layout/node'
import { asTurnedInCell } from '#core/layout/turn/child'

import {
  gridCells,
  gridItem,
  SHARED_TRACK,
  SPAN,
  TEMPLATE,
  tracksAround,
  type GridAxis
} from './cells'
import type { CellContent } from './content'

const CELL_ALIGN = {
  AUTO: undefined,
  MIN: 'start',
  CENTER: 'center',
  MAX: 'end'
} as const satisfies Record<SceneNode['gridChildVerticalAlign'], Style['alignSelf']>

/** Whether a layer gives the tracks it sits in along `axis` a size to fit, rather than filling them. */
function fitsTracks(
  frame: SceneNode,
  child: SceneNode,
  axis: GridAxis,
  content: CellContent
): boolean {
  if (!inLayoutFlow(child)) return false
  const along = axis === 'column' ? 'HORIZONTAL' : 'VERTICAL'
  if (layoutSizingInParent(frame, asTurnedInCell(child), along) !== 'FILL') return true
  return content.needsRoom(child, axis)
}

/**
 * A grid's own tracks along `axis` as Figma sizes them. Shares keep their part of the room whatever
 * their content, and take all of it even when they add up to less than one. A track that fits its
 * content and has none to fit, as when only empty layers fill it, is one share.
 */
function layoutTracks(
  graph: SceneGraph,
  frame: SceneNode,
  axis: GridAxis,
  content: CellContent,
  cellsOf: () => ReadonlyMap<string, GridPosition>
): LayoutTrack[] {
  const own = frame[TEMPLATE[axis]]
  const automatic = axis === 'row' && frame.gridAutoTracks === 'ROWS'
  if (!automatic && !own.some(({ sizing }) => sizing === 'AUTO')) return own.map(sized(own))
  const cells = cellsOf()
  const tracks = automatic ? tracksAround(frame, axis, cells) : own
  const fitted = new Set<number>()
  for (const child of graph.getChildren(frame.id)) {
    const cell = cells.get(child.id)
    if (!cell || !fitsTracks(frame, child, axis, content)) continue
    for (let track = cell[axis]; track < cell[axis] + cell[SPAN[axis]]; track++) fitted.add(track)
  }
  const shared = tracks.map((track, index) =>
    track.sizing === 'AUTO' && !fitted.has(index + 1) ? SHARED_TRACK : track
  )
  return shared.map(sized(shared))
}

function sized(tracks: readonly GridTrack[]): (track: GridTrack) => LayoutTrack {
  const shares = sumBy(tracks, ({ sizing, value }) => (sizing === 'FR' ? value : 0))
  const scale = shares > 0 && shares < 1 ? 1 / shares : 1
  return ({ sizing, value }) => {
    if (sizing === 'FR') return `minmax(0, ${value * scale}fr)`
    return sizing === 'FIXED' ? value : 'max-content'
  }
}

/** Gives a layout node the tracks and gaps of the grid `node`. */
export function setGridTracks(
  layoutNode: LayoutNode,
  graph: SceneGraph,
  node: SceneNode,
  content: CellContent
): void {
  const { style } = layoutNode
  // Only tracks that depend on where layers sit need their cells.
  const cellsOf = once(() => gridCells(graph, node))
  style.gridTemplateColumns = layoutTracks(graph, node, 'column', content, cellsOf)
  style.gridTemplateRows = layoutTracks(graph, node, 'row', content, cellsOf)
  // Tracks that leave room keep their size and pack at the start.
  style.justifyContent = 'start'
  style.columnGap = node.gridColumnGap
  style.rowGap = node.gridRowGap
}

function configureAsGrid(
  layoutNode: LayoutNode,
  graph: SceneGraph,
  node: SceneNode,
  direction: Exclude<SceneNode['layoutDirection'], 'AUTO'>,
  content: CellContent
): void {
  layoutNode.style.display = 'grid'
  layoutNode.style.direction = direction === 'RTL' ? 'rtl' : 'ltr'
  layoutNode.style.width = node.width
  if (node.gridTemplateRows.length > 0 || node.height > 0) {
    layoutNode.style.height = node.height
  }

  setGridTracks(layoutNode, graph, node, content)

  setLayoutPadding(layoutNode, node)
}

export function createGridChildNode(
  graph: SceneGraph,
  child: SceneNode,
  content: CellContent
): LayoutNode {
  const item = createLayoutNode()
  if (!child.visible || isEmptyBoolean(child)) {
    item.style.display = 'none'
  } else {
    // Each axis fills its cell on its own, as in Figma: grow for width, stretch for height.
    const parent = child.parentId ? graph.getNode(child.parentId) : undefined
    if (parent) Object.assign(item.style, gridItem(parent, child).style)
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
    if (item.style.justifySelf === 'stretch' || item.style.alignSelf === 'stretch') {
      content.measure(item, child)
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
  content: CellContent,
  sizedOnItsOwn: (child: SceneNode) => SceneNode
): LayoutNode {
  const root = createLayoutNode()
  const direction = resolveNodeLayoutDirection(frame, inheritedDirection)
  configureAsGrid(root, graph, frame, direction, content)

  const children = graph.getChildren(frame.id)
  for (const listed of children) {
    const child = sizedOnItsOwn(listed)
    if (child.layoutPositioning === 'ABSOLUTE') {
      const item = createLayoutNode()
      configureAbsoluteChild(item, child)
      root.append(item)
    } else {
      const item = createGridChildNode(graph, child, content)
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
  content.settleRows(root)

  return root
}

/** The size in pixels of each row or column of a grid as layout sizes it now. */
export function gridTrackSizes(
  graph: SceneGraph,
  frame: SceneNode,
  axis: GridAxis,
  content: CellContent
): number[] {
  // The layers have their own sizes by now, and a track's does not depend on the direction.
  const root = buildGridTree(graph, frame, 'LTR', content, (child) => child)
  // Taffy sizes a node without children as a leaf, which has no tracks.
  if (root.children.length === 0) root.append(new LayoutNode({ display: 'none' }))
  computeLayout(root, {}, { grids: true })
  const tracks = axis === 'row' ? root.grid?.rows : root.grid?.columns
  return tracks?.positions.map(({ start, end }) => end - start) ?? []
}
