import type { GridTrackReorderEntry } from '@figma/plugin-typings/plugin-api-standalone'

import type { GridPosition, GridTrack, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { slotScope } from '@open-pencil/scene-graph/slots'

import {
  gridCells,
  gridTracks,
  lastTrack,
  lengthened,
  rememberedCells,
  SHARED_TRACK,
  SPAN,
  TEMPLATE,
  tracksAround,
  type GridAxis
} from './cells'

// How Figma edits a grid: where a new layer goes, and what becomes of the layers when tracks are
// added, removed, or moved.

/** Where a grid's tracks and cells change to: the frame's fields, and each moved child's cell. */
export interface GridEdit {
  frame: Partial<Pick<SceneNode, 'gridTemplateRows' | 'gridTemplateColumns'>>
  cells: Map<string, GridPosition>
}

/** `count` equal rows or columns. */
function sharedGridTracks(count: number): GridTrack[] {
  return Array.from({ length: count }, () => ({ ...SHARED_TRACK }))
}

/** The places a cell covers, one per row and column. */
function* places(cell: GridPosition): Generator<string> {
  for (let row = cell.row; row < cell.row + cell.rowSpan; row++)
    for (let column = cell.column; column < cell.column + cell.columnSpan; column++)
      yield `${row}:${column}`
}

function takenPlaces(cells: Iterable<GridPosition>): Set<string> {
  const taken = new Set<string>()
  for (const cell of cells) for (const place of places(cell)) taken.add(place)
  return taken
}

function isFree(cell: GridPosition, taken: ReadonlySet<string>): boolean {
  for (const place of places(cell)) if (taken.has(place)) return false
  return true
}

/**
 * The first free place for a layer of the given spans, row by row, no sooner than `from`. A span
 * wider than the grid is as wide as the grid, as it can sit nowhere else.
 */
function firstFree(
  { rowSpan, columnSpan: wanted }: Pick<GridPosition, 'rowSpan' | 'columnSpan'>,
  columns: number,
  taken: ReadonlySet<string>,
  from: Pick<GridPosition, 'row' | 'column'> = { row: 1, column: 1 }
): GridPosition {
  const columnSpan = Math.min(wanted, columns)
  for (let row = from.row; ; row++)
    for (
      let column = row === from.row ? from.column : 1;
      column <= columns - columnSpan + 1;
      column++
    ) {
      const cell = { row, column, rowSpan, columnSpan }
      if (isFree(cell, taken)) return cell
    }
}

/**
 * The tracks a frame becomes a grid with, whatever it had as a grid before: two equal columns and
 * two equal rows, as in Figma, and more where its children need them.
 */
export function newGridTracks(
  graph: SceneGraph,
  frame: SceneNode
): Pick<SceneNode, 'gridTemplateRows' | 'gridTemplateColumns'> {
  const grid = { ...frame, gridTemplateColumns: sharedGridTracks(2) }
  const cells = [...gridCells(graph, grid).values()]
  return {
    gridTemplateColumns: sharedGridTracks(Math.max(2, lastTrack(cells, 'column'))),
    gridTemplateRows: sharedGridTracks(Math.max(2, lastTrack(cells, 'row')))
  }
}

/**
 * The edit that places a layer in the first free cell, as Figma does with one added to a grid,
 * with a row more when every cell is taken. The others keep the cells they show.
 */
export function placeInGrid(graph: SceneGraph, frame: SceneNode, childId: string): GridEdit {
  // The cell it had in the grid it came from says nothing about this one.
  const cells = gridCells(graph, frame, childId)
  const gridTemplateColumns = lengthened(tracksAround(frame, 'column', cells), 1)
  const cell = firstFree(
    graph.getNode(childId)?.gridPosition ?? { rowSpan: 1, columnSpan: 1 },
    gridTemplateColumns.length,
    takenPlaces(cells.values())
  )
  cells.set(childId, cell)
  const rows = lengthened(frame.gridTemplateRows, lastTrack(cells.values(), 'row'))
  return { frame: { gridTemplateColumns, gridTemplateRows: rows }, cells }
}

/**
 * The edit that makes room for a hidden layer that shows again, as Figma does, or null when its cell
 * is still free. It keeps its cell, and layers in the way move to the next free ones; one that
 * starts before it stays, and it moves instead. A cell the grid has dropped becomes the first free.
 * Inside an instance, layers keep the cells their component gives them.
 */
export function showInGrid(
  graph: SceneGraph,
  childId: string
): { frame: SceneNode; edit: GridEdit } | null {
  const frame = graph.getNode(graph.getNode(childId)?.parentId ?? '')
  if (frame?.layoutMode !== 'GRID' || frame.gridItemsPositioning !== 'MANUAL') return null
  if (slotScope(graph, frame.id).kind !== 'free') return null
  const cell = rememberedCells(graph, frame).get(childId)
  if (!cell) return null
  const shown = gridCells(graph, frame)
  const rows = gridTracks(graph, frame, 'row')
  const columns = gridTracks(graph, frame, 'column').length
  const taken = takenPlaces(shown.values())
  const inside = cell.row <= rows.length && cell.column <= columns
  if (inside && isFree(cell, taken)) return null
  const cells = new Map<string, GridPosition>()
  if (inside) {
    taken.clear()
    // The layer that shows comes first, so it wins the cell from one that starts there too.
    const inOrder = [[childId, cell] as const, ...shown].sort(
      ([, a], [, b]) => a.row - b.row || a.column - b.column
    )
    for (const [id, own] of inOrder) {
      const next = firstFree(own, columns, taken, own)
      cells.set(id, next)
      for (const place of places(next)) taken.add(place)
    }
  } else {
    cells.set(childId, firstFree(cell, columns, taken))
  }
  const gridTemplateRows = lengthened(rows, lastTrack(cells.values(), 'row'))
  return { frame, edit: { frame: { gridTemplateRows }, cells } }
}

export type GridCellProblem = 'outside' | 'occupied'

/** Why a child cannot take `cell`, or null when it can. */
export function gridCellProblem(
  graph: SceneGraph,
  frame: SceneNode,
  childId: string,
  cell: GridPosition
): GridCellProblem | null {
  const rows = gridTracks(graph, frame, 'row').length
  const columns = gridTracks(graph, frame, 'column').length
  if (cell.row < 1 || cell.column < 1 || cell.row > rows || cell.column > columns) return 'outside'
  // The others are checked where they show now, which is where the edit keeps them.
  const cells = gridCells(graph, frame)
  cells.delete(childId)
  // Figma words a span that runs past the edge as a taken cell.
  const runsPast = cell.row + cell.rowSpan - 1 > rows || cell.column + cell.columnSpan - 1 > columns
  return runsPast || !isFree(cell, takenPlaces(cells.values())) ? 'occupied' : null
}

function occupiedTracks(cells: Iterable<GridPosition>, axis: GridAxis): Set<number> {
  const occupied = new Set<number>()
  for (const cell of cells)
    for (let track = cell[axis]; track < cell[axis] + cell[SPAN[axis]]; track++) occupied.add(track)
  return occupied
}

/** Children placed again row by row into `columns` columns, in the order their cells read. */
function reflowed(cells: Map<string, GridPosition>, columns: number): Map<string, GridPosition> {
  const inOrder = [...cells].sort(([, a], [, b]) => a.row - b.row || a.column - b.column)
  const placed = new Map<string, GridPosition>()
  const taken = new Set<string>()
  for (const [id, cell] of inOrder) {
    const next = firstFree(cell, columns, taken)
    placed.set(id, next)
    for (const place of places(next)) taken.add(place)
  }
  return placed
}

/**
 * The edit that gives a grid `count` rows or columns, as Figma does: new ones are like the last,
 * and fewer drops empty ones from the end. Columns that hold layers reflow them into the ones
 * left, adding rows; rows that hold layers cannot go, so the answer is null.
 */
export function resizeGrid(
  graph: SceneGraph,
  frame: SceneNode,
  axis: GridAxis,
  count: number
): GridEdit | null {
  const cells = gridCells(graph, frame)
  const tracks = gridTracks(graph, frame, axis)
  if (count >= tracks.length)
    return { frame: { [TEMPLATE[axis]]: lengthened(tracks, count) }, cells }
  const occupied = occupiedTracks(cells.values(), axis)
  if (occupied.size > count) {
    if (axis === 'row') return null
    const moved = reflowed(cells, count)
    const rows = lengthened(gridTracks(graph, frame, 'row'), lastTrack(moved.values(), 'row'))
    return {
      frame: { gridTemplateColumns: tracks.slice(0, count), gridTemplateRows: rows },
      cells: moved
    }
  }
  const dropped = new Set<number>()
  for (let track = tracks.length; tracks.length - dropped.size > count; track--)
    if (!occupied.has(track)) dropped.add(track)
  const shifted = new Map(
    [...cells, ...rememberedCells(graph, frame)].map(([id, cell]) => {
      const before = [...dropped].filter((track) => track < cell[axis]).length
      return [id, { ...cell, [axis]: cell[axis] - before }]
    })
  )
  const kept = tracks.filter((_, index) => !dropped.has(index + 1))
  return { frame: { [TEMPLATE[axis]]: kept }, cells: shifted }
}

/**
 * The edit that moves a grid's tracks at `indices`, counted from 0, before the one at `insertion`,
 * with the layers in them. Tracks a layer spans move together, and none go inside a span.
 */
export function reorderGridTracks(
  graph: SceneGraph,
  frame: SceneNode,
  axis: GridAxis,
  indices: readonly number[],
  insertion: number
): GridEdit & { moves: GridTrackReorderEntry[] } {
  const cells = gridCells(graph, frame)
  const tracks = gridTracks(graph, frame, axis)
  const spans = [...cells.values()]
    .map((cell) => ({ start: cell[axis] - 1, end: cell[axis] - 1 + cell[SPAN[axis]] }))
    .filter(({ start, end }) => end - start > 1)
  const moving = new Set(indices)
  let target = insertion
  // One span can reach into another, so both settle once a pass changes nothing.
  for (let settled = false; !settled;) {
    settled = true
    for (const { start, end } of spans) {
      const members = Array.from({ length: end - start }, (_, offset) => start + offset)
      if (
        members.some((track) => moving.has(track)) &&
        !members.every((track) => moving.has(track))
      ) {
        for (const track of members) moving.add(track)
        settled = false
      }
      if (target > start && target < end) {
        target = start
        settled = false
      }
    }
  }
  const all = tracks.map((_, index) => index)
  const order = [
    ...all.filter((index) => index < target && !moving.has(index)),
    ...all.filter((index) => moving.has(index)),
    ...all.filter((index) => index >= target && !moving.has(index))
  ]
  const placeOf = new Map(order.map((from, to) => [from, to]))
  const moved = new Map(
    [...cells, ...rememberedCells(graph, frame)].map(([id, cell]) => {
      const to = placeOf.get(cell[axis] - 1) ?? cell[axis] - 1
      return [id, { ...cell, [axis]: to + 1 }]
    })
  )
  return {
    frame: { [TEMPLATE[axis]]: order.map((index) => tracks[index]) },
    cells: moved,
    moves: all
      .filter((index) => moving.has(index))
      .map((from) => ({ from, to: placeOf.get(from) ?? from }))
  }
}
