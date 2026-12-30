import type { GridPosition, GridTrack, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { inLayoutFlow } from '@open-pencil/scene-graph/layout'
import { computeLayout, LayoutNode } from '@open-pencil/taffy'

/** The two directions a grid's tracks run in. */
export type GridAxis = 'row' | 'column'

export const TEMPLATE = { row: 'gridTemplateRows', column: 'gridTemplateColumns' } as const
export const SPAN = { row: 'rowSpan', column: 'columnSpan' } as const

/** The track a grid gets where nothing says otherwise: an equal share, as Figma's grids start. */
export const SHARED_TRACK: GridTrack = { sizing: 'FR', value: 1 }

/** The layout node of a grid's child with only its place in the grid. */
export function gridItem(frame: SceneNode, { gridPosition }: SceneNode): LayoutNode {
  if (!gridPosition) return new LayoutNode()
  const { row, column, rowSpan, columnSpan } = gridPosition
  // A grid that flows its layers takes only their spans.
  const flows = frame.gridItemsPositioning === 'ROW_AUTO_FLOW'
  return new LayoutNode({
    gridRow: { start: flows ? 'auto' : row, span: rowSpan },
    gridColumn: { start: flows ? 'auto' : column, span: columnSpan }
  })
}

/**
 * The cell each child of a grid sits in, counted from 1 as CSS counts lines: the one it is placed
 * in, or for a child with none the one layout flows it to. Hidden layers and empty booleans take no
 * cell, as in Figma. `leftOut` names a child to go without.
 */
export function gridCells(
  graph: SceneGraph,
  frame: SceneNode,
  leftOut?: string
): Map<string, GridPosition> {
  const placed = graph
    .getChildren(frame.id)
    .filter((child) => inLayoutFlow(child) && child.id !== leftOut)
  if (placed.length === 0) return new Map()
  // Where layers go depends on how many tracks there are, not on their sizes.
  const grid = new LayoutNode({
    display: 'grid',
    gridTemplateRows: frame.gridTemplateRows.map(() => 0),
    gridTemplateColumns: frame.gridTemplateColumns.map(() => 0)
  })
  const ids = new Map<LayoutNode, string>()
  for (const child of placed) {
    const item = gridItem(frame, child)
    ids.set(item, child.id)
    grid.append(item)
  }
  computeLayout(grid, {}, { grids: true })
  const cells = new Map<string, GridPosition>()
  for (const { node, rowStart, rowEnd, columnStart, columnEnd } of grid.grid?.items ?? []) {
    const id = ids.get(node)
    if (id === undefined) continue
    cells.set(id, {
      row: rowStart,
      column: columnStart,
      rowSpan: rowEnd - rowStart,
      columnSpan: columnEnd - columnStart
    })
  }
  return cells
}

/** The cells hidden layers of a grid remember, which others can take meanwhile. */
export function rememberedCells(graph: SceneGraph, frame: SceneNode): Map<string, GridPosition> {
  const cells = new Map<string, GridPosition>()
  for (const child of graph.getChildren(frame.id))
    if (child.gridPosition && child.layoutPositioning !== 'ABSOLUTE' && !inLayoutFlow(child))
      cells.set(child.id, child.gridPosition)
  return cells
}

/** The last row or column that `cells` reach. */
export function lastTrack(cells: Iterable<GridPosition>, axis: GridAxis): number {
  let last = 0
  for (const cell of cells) last = Math.max(last, cell[axis] + cell[SPAN[axis]] - 1)
  return last
}

/**
 * A grid's rows or columns: its own, and those its children need past them, which size to fit. A
 * grid with automatic rows has as many as its children use, at least one, new ones like its last.
 */
export function gridTracks(graph: SceneGraph, frame: SceneNode, axis: GridAxis): GridTrack[] {
  return tracksAround(frame, axis, gridCells(graph, frame))
}

/** The rows or columns of a grid whose children sit in `cells`. */
export function tracksAround(
  frame: SceneNode,
  axis: GridAxis,
  cells: ReadonlyMap<string, GridPosition>
): GridTrack[] {
  const own = frame[TEMPLATE[axis]].map((track) => ({ ...track }))
  const used = lastTrack(cells.values(), axis)
  if (axis === 'row' && frame.gridAutoTracks === 'ROWS') {
    const count = Math.max(1, used)
    return lengthened(own, count).slice(0, count)
  }
  while (own.length < used) own.push({ sizing: 'AUTO', value: 0 })
  return own
}

/** `tracks` made `count` long, new ones like the last, as Figma adds them. */
export function lengthened(tracks: readonly GridTrack[], count: number): GridTrack[] {
  const longer = [...tracks]
  while (longer.length < count) longer.push({ ...(longer.at(-1) ?? SHARED_TRACK) })
  return longer
}
