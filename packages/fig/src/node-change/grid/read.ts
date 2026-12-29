import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import type { GridPosition, GridTrack, SceneNode } from '@open-pencil/scene-graph'
import { compareOrderKeys } from '@open-pencil/scene-graph/order-keys'

import { GRID_AXES, GRID_AXIS_NAMES, type GridAxis } from './fields'

const uintSchema = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(0xffffffff))
const guidSchema = v.pipe(
  v.object({ sessionID: uintSchema, localID: uintSchema }),
  v.check((id) => !isUnsetGuid(id))
)
const orderSchema = v.object({
  entries: v.array(v.object({ id: guidSchema, position: v.pipe(v.string(), v.nonEmpty()) }))
})
const sizingFunctionSchema = v.object({
  type: v.picklist(['FIXED', 'FLEX', 'HUG']),
  value: v.pipe(v.number(), v.finite(), v.minValue(0))
})
const trackSizeSchema = v.object({
  minSizing: sizingFunctionSchema,
  maxSizing: sizingFunctionSchema
})
const sizingSchema = v.object({
  entries: v.array(v.object({ id: guidSchema, trackSize: trackSizeSchema }))
})

export type TrackPosition = v.InferOutput<typeof orderSchema>['entries'][number]
export type TrackSizingFunction = v.InferOutput<typeof sizingFunctionSchema>

/** A saved axis's tracks in the order they show, or undefined when two share an ID or a key. */
export function orderedGridTracks(value: unknown): TrackPosition[] | undefined {
  const parsed = v.safeParse(orderSchema, value)
  if (!parsed.success) return undefined
  const { entries } = parsed.output
  const ids = new Set(entries.map(({ id }) => guidToString(id)))
  const positions = new Set(entries.map(({ position }) => position))
  if (ids.size !== entries.length || positions.size !== entries.length) return undefined
  return entries.toSorted((a, b) => compareOrderKeys(a.position, b.position))
}

/** The IDs a layer's file saved its grid's tracks under. */
export function savedGridTrackIds(node: SceneNode): string[] {
  return GRID_AXIS_NAMES.flatMap((axis) => {
    const tracks = orderedGridTracks(node.source.fig.rawNodeFields[GRID_AXES[axis].order]) ?? []
    return tracks.map(({ id }) => guidToString(id))
  })
}

/** A saved track as the scene keeps it. Figma always writes the same minimum and maximum. */
function sceneTrack({
  minSizing,
  maxSizing
}: v.InferOutput<typeof trackSizeSchema>): GridTrack | undefined {
  const { type, value } = minSizing
  if (type !== maxSizing.type || value !== maxSizing.value) return undefined
  if (type === 'FLEX') return { sizing: 'FR', value }
  if (type === 'HUG') return value === 1 ? { sizing: 'AUTO', value: 0 } : undefined
  return { sizing: 'FIXED', value }
}

interface SavedAxis {
  tracks: GridTrack[]
  /** Each track's line, counted from 1, by the ID the layers in it name. */
  lines: ReadonlyMap<string, number>
}

/** A grid as its record saves it, which the records of the layers in it refer to. */
export interface SavedGrid extends Record<GridAxis, SavedAxis> {
  flows: boolean
}

function savedAxis(record: NodeChange, axis: GridAxis): SavedAxis | undefined {
  const { order, sizing } = GRID_AXES[axis]
  if (record[order] === undefined && record[sizing] === undefined)
    return { tracks: [], lines: new Map() }
  const ordered = orderedGridTracks(record[order])
  const sizes = v.safeParse(sizingSchema, record[sizing])
  if (!ordered || !sizes.success || sizes.output.entries.length !== ordered.length) return undefined
  const sizeById = new Map(
    sizes.output.entries.map(({ id, trackSize }) => [guidToString(id), trackSize])
  )
  const tracks: GridTrack[] = []
  const lines = new Map<string, number>()
  for (const { id } of ordered) {
    const key = guidToString(id)
    const size = sizeById.get(key)
    const track = size && sceneTrack(size)
    if (!track) return undefined
    lines.set(key, tracks.push(track))
  }
  return { tracks, lines }
}

/**
 * The grid a record saves, or undefined when it saves none, or one with a track the scene cannot
 * hold. Such a grid stays as it was saved, a frame whose layers keep their places, rather than
 * become an editable one with made-up sizes.
 */
export function savedGrid(record: NodeChange): SavedGrid | undefined {
  if (record.stackMode !== 'GRID') return undefined
  const column = savedAxis(record, 'column')
  const row = savedAxis(record, 'row')
  return column && row && { column, row, flows: record.gridReflowEnabled === true }
}

/** The layout of a record that saves `grid`, or nothing for one that saves none. */
export function gridLayoutProps(
  record: NodeChange,
  grid: SavedGrid | undefined
): Partial<SceneNode> {
  if (!grid) return {}
  return {
    layoutMode: 'GRID',
    gridTemplateColumns: grid.column.tracks,
    gridTemplateRows: grid.row.tracks,
    gridColumnGap: record.gridColumnGap ?? 0,
    gridRowGap: record.gridRowGap ?? 0,
    gridAutoTracks: record.gridAutoTracks === 'ROWS' ? 'ROWS' : 'NONE',
    gridItemsPositioning: grid.flows ? 'ROW_AUTO_FLOW' : 'MANUAL'
  }
}

/** A line no layer is held to, which leaves it to flow. */
const ANY_LINE = 0

/**
 * The cell a layer's record names in the grid around it. A grid that flows its layers reads only
 * their spans, though Figma can leave the cells they had before. A cell in a track the grid no
 * longer has, as a hidden layer can keep, is no cell either.
 */
function savedGridPosition(record: NodeChange, grid: SavedGrid | undefined): GridPosition | null {
  if (!grid) return null
  const line = (axis: GridAxis) => {
    const anchor = record[GRID_AXES[axis].anchor]
    return anchor && grid[axis].lines.get(guidToString(anchor))
  }
  const column = line('column')
  const row = line('row')
  const columnSpan = record.gridColumnSpan || 1
  const rowSpan = record.gridRowSpan || 1
  if (!grid.flows && column && row) return { column, row, columnSpan, rowSpan }
  if (columnSpan === 1 && rowSpan === 1) return null
  return { column: ANY_LINE, row: ANY_LINE, columnSpan, rowSpan }
}

/** Where a layer's record puts it in the grid around it, and where it sits in that cell. */
export function gridCellProps(record: NodeChange, grid: SavedGrid | undefined) {
  return {
    gridPosition: savedGridPosition(record, grid),
    gridChildHorizontalAlign: record.gridChildHorizontalAlign ?? 'AUTO',
    gridChildVerticalAlign: record.gridChildVerticalAlign ?? 'AUTO'
  } satisfies Partial<SceneNode>
}
