import { partition } from 'es-toolkit/array'

import type { SceneGraph } from '../graph'
import type { GridPosition, GridTrack, SceneNode } from '../types'
import { inLayoutFlow } from './flow'
import { includedStrokeWeights } from './strokes'

/** The two directions a grid's tracks run in. */
export type GridAxis = 'row' | 'column'

/** The track a grid gets where nothing says otherwise: an equal share, as Figma's grids start. */
const SHARED_TRACK: GridTrack = { sizing: 'FR', value: 1 }

const TEMPLATE = { row: 'gridTemplateRows', column: 'gridTemplateColumns' } as const
const SPAN = { row: 'rowSpan', column: 'columnSpan' } as const

/** Where a grid's tracks and cells change to: the frame's fields, and each moved child's cell. */
export interface GridEdit {
  frame: Partial<Pick<SceneNode, 'gridTemplateRows' | 'gridTemplateColumns'>>
  cells: Map<string, GridPosition>
}

/** One track a reorder moves, from its index to its new one. */
export interface GridTrackMove {
  from: number
  to: number
}

/** `count` equal rows or columns. */
function sharedGridTracks(count: number): GridTrack[] {
  return Array.from({ length: count }, () => ({ ...SHARED_TRACK }))
}

/** The children a grid places in cells: all but those that ignore its layout. */
function placedChildren(graph: SceneGraph, frame: SceneNode): SceneNode[] {
  return graph.getChildren(frame.id).filter((child) => child.layoutPositioning !== 'ABSOLUTE')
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
 * The first free place for `cell` from `from` on, row by row, keeping the row or column it names;
 * 0 names none, as a layer placed on one axis alone leaves the other. A span wider than the grid
 * is as wide as the grid, as it can sit nowhere else.
 */
function firstFree(
  cell: GridPosition,
  columns: number,
  taken: ReadonlySet<string>,
  from = { row: 1, column: 1 }
): GridPosition {
  const columnSpan = Math.min(cell.columnSpan, columns)
  const lastColumn = columns - columnSpan + 1
  // A named row that is full takes the layer all the same, as CSS lays it over the others.
  const lastRow = cell.row >= 1 ? cell.row : Infinity
  for (let row = cell.row >= 1 ? cell.row : from.row; row <= lastRow; row++) {
    const starts = cell.row < 1 && row === from.row ? from.column : 1
    const named = cell.column >= 1
    for (
      let column = named ? cell.column : starts;
      column <= (named ? cell.column : lastColumn);
      column++
    ) {
      const candidate = { ...cell, row, column, columnSpan }
      if (isFree(candidate, taken)) return candidate
    }
  }
  return { ...cell, row: lastRow, column: Math.max(cell.column, 1), columnSpan }
}

function lastTrack(cells: Iterable<GridPosition>, axis: GridAxis): number {
  let last = 0
  for (const cell of cells) last = Math.max(last, cell[axis] + cell[SPAN[axis]] - 1)
  return last
}

/** The cell a layer asks for: none of its own in a grid that flows its layers, but its span. */
function wantedCell(frame: SceneNode, child: SceneNode): GridPosition {
  const { row = 0, column = 0, rowSpan = 1, columnSpan = 1 } = child.gridPosition ?? {}
  return frame.gridItemsPositioning === 'ROW_AUTO_FLOW'
    ? { row: 0, column: 0, rowSpan, columnSpan }
    : { row, column, rowSpan, columnSpan }
}

/**
 * The cell each child of a grid sits in, counted from 1 as CSS counts lines: the one it is placed
 * in, or for a child with none the next free one, row by row, as layout flows it. Hidden layers
 * and empty booleans flow last, as layout gives them no room. `leftOut` names a child to go without.
 */
export function gridCells(
  graph: SceneGraph,
  frame: SceneNode,
  leftOut?: string
): Map<string, GridPosition> {
  const cells = new Map<string, GridPosition>()
  const flowing: SceneNode[] = []
  for (const child of placedChildren(graph, frame)) {
    if (child.id === leftOut) continue
    const cell = wantedCell(frame, child)
    if (cell.row >= 1 && cell.column >= 1) cells.set(child.id, cell)
    else flowing.push(child)
  }
  const columns = Math.max(1, frame.gridTemplateColumns.length, lastTrack(cells.values(), 'column'))
  const taken = takenPlaces(cells.values())
  let from = { row: 1, column: 1 }
  const [shown, roomless] = partition(flowing, inLayoutFlow)
  for (const child of [...shown, ...roomless]) {
    const wanted = wantedCell(frame, child)
    const cell = firstFree(wanted, columns, taken, from)
    cells.set(child.id, cell)
    for (const place of places(cell)) taken.add(place)
    if (wanted.row < 1) from = { row: cell.row, column: cell.column }
  }
  return cells
}

/**
 * A grid's rows or columns: its own, and those its children need past them, which size to fit. A
 * grid with automatic rows has as many as its children use, at least one, new ones like its last.
 */
export function gridTracks(graph: SceneGraph, frame: SceneNode, axis: GridAxis): GridTrack[] {
  return tracksAround(frame, axis, gridCells(graph, frame))
}

/** The rows or columns of a grid whose children sit in `cells`. */
function tracksAround(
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
function lengthened(tracks: readonly GridTrack[], count: number): GridTrack[] {
  const longer = [...tracks]
  while (longer.length < count) longer.push({ ...(longer.at(-1) ?? SHARED_TRACK) })
  return longer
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
  const { rowSpan, columnSpan } = graph.getNode(childId)?.gridPosition ?? {
    rowSpan: 1,
    columnSpan: 1
  }
  const cell = firstFree(
    { row: 0, column: 0, rowSpan, columnSpan },
    gridTemplateColumns.length,
    takenPlaces(cells.values())
  )
  cells.set(childId, cell)
  const rows = lengthened(frame.gridTemplateRows, lastTrack(cells.values(), 'row'))
  return { frame: { gridTemplateColumns, gridTemplateRows: rows }, cells }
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
    const next = firstFree({ ...cell, row: 0, column: 0 }, columns, taken)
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
    [...cells].map(([id, cell]) => {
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
): GridEdit & { moves: GridTrackMove[] } {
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
    [...cells].map(([id, cell]) => {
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

/**
 * The size in pixels a track has now: a fixed one its own, one that fits its content the widest
 * layer in it alone, and a share its part of the room the others leave.
 */
export function gridTrackSize(
  graph: SceneGraph,
  frame: SceneNode,
  axis: GridAxis,
  index: number
): number {
  const tracks = gridTracks(graph, frame, axis)
  const cells = gridCells(graph, frame)
  const across = axis === 'column'
  const fitted = (track: number) => {
    let size = 0
    for (const [id, cell] of cells) {
      if (cell[axis] !== track + 1 || cell[SPAN[axis]] !== 1) continue
      const child = graph.getNode(id)
      if (child?.visible) size = Math.max(size, across ? child.width : child.height)
    }
    return size
  }
  const own = (track: GridTrack, at: number) =>
    track.sizing === 'FIXED' ? track.value : fitted(at)
  const track = tracks.at(index)
  if (!track) return 0
  if (track.sizing !== 'FR') return own(track, index)
  const gap = across ? frame.gridColumnGap : frame.gridRowGap
  const stroke = includedStrokeWeights(frame)
  const padding = across
    ? frame.paddingLeft + frame.paddingRight + stroke.left + stroke.right
    : frame.paddingTop + frame.paddingBottom + stroke.top + stroke.bottom
  let room = (across ? frame.width : frame.height) - padding - gap * (tracks.length - 1)
  let shares = 0
  for (const [at, other] of tracks.entries()) {
    if (other.sizing === 'FR') shares += other.value
    else room -= own(other, at)
  }
  return shares > 0 ? (Math.max(0, room) * track.value) / shares : 0
}
