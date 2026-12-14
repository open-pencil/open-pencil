import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import type { GridPosition, GridTrack, SceneNode } from '@open-pencil/scene-graph'
import { compareOrderKeys } from '@open-pencil/scene-graph/order-keys'

import { GRID_AXES, isGridMode, type GridAxis } from './fields'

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
const sizeSchema = v.object({
  entries: v.array(v.object({ id: guidSchema, trackSize: trackSizeSchema }))
})

export type TrackPosition = v.InferOutput<typeof orderSchema>['entries'][number]
export type TrackSizingFunction = v.InferOutput<typeof sizingFunctionSchema>

export function orderedGridTracks(value: unknown): TrackPosition[] | undefined {
  const parsed = v.safeParse(orderSchema, value)
  if (!parsed.success) return undefined
  const { entries } = parsed.output
  if (
    new Set(entries.map(({ id }) => guidToString(id))).size !== entries.length ||
    new Set(entries.map(({ position }) => position)).size !== entries.length
  )
    return undefined
  return entries.toSorted((a, b) => compareOrderKeys(a.position, b.position))
}

function sceneTrack({
  minSizing,
  maxSizing
}: v.InferOutput<typeof trackSizeSchema>): GridTrack | undefined {
  if (minSizing.type !== maxSizing.type || minSizing.value !== maxSizing.value) return undefined
  if (minSizing.type === 'FLEX') return { sizing: 'FR', value: minSizing.value }
  if (minSizing.type === 'HUG')
    return minSizing.value === 1 ? { sizing: 'AUTO', value: 0 } : undefined
  // FIXED/FIXED follows the schema; a native fixed-track sample is unconfirmed.
  return { sizing: minSizing.type, value: minSizing.value }
}

interface DecodedAxis {
  tracks: GridTrack[]
  indices: Map<string, number>
}

function decodeAxis(record: NodeChange, axis: GridAxis): DecodedAxis | undefined {
  if (record[axis.order] === undefined && record[axis.sizing] === undefined) {
    return { tracks: [], indices: new Map() }
  }
  const ordered = orderedGridTracks(record[axis.order])
  const sizes = v.safeParse(sizeSchema, record[axis.sizing])
  if (!ordered || !sizes.success || sizes.output.entries.length !== ordered.length) return undefined
  const byId = new Map(
    sizes.output.entries.map(({ id, trackSize }) => [guidToString(id), trackSize])
  )
  if (byId.size !== ordered.length) return undefined
  const tracks: GridTrack[] = []
  const indices = new Map<string, number>()
  for (const [index, { id }] of ordered.entries()) {
    const key = guidToString(id)
    const size = byId.get(key)
    const track = size && sceneTrack(size)
    // The scene model cannot represent arbitrary min/max. Keep both axes raw rather than
    // making a partially editable grid with fabricated sizes or shifted anchor indices.
    if (!track) return undefined
    tracks.push(track)
    indices.set(key, index + 1)
  }
  return { tracks, indices }
}

function gridAxes(record: NodeChange): [DecodedAxis, DecodedAxis] | undefined {
  if (!isGridMode(record.stackMode)) return undefined
  const [col, row] = GRID_AXES
  const columns = decodeAxis(record, col)
  const rows = decodeAxis(record, row)
  return columns && rows ? [columns, rows] : undefined
}

export function gridLayoutFromRecord(
  record: NodeChange
):
  | Pick<
      SceneNode,
      'layoutMode' | 'gridTemplateColumns' | 'gridTemplateRows' | 'gridColumnGap' | 'gridRowGap'
    >
  | undefined {
  const axes = gridAxes(record)
  const columnGap = record.gridColumnGap
  const rowGap = record.gridRowGap
  if (!axes) return undefined
  return {
    layoutMode: 'GRID',
    gridTemplateColumns: axes[0].tracks,
    gridTemplateRows: axes[1].tracks,
    gridColumnGap: typeof columnGap === 'number' && Number.isFinite(columnGap) ? columnGap : 0,
    gridRowGap: typeof rowGap === 'number' && Number.isFinite(rowGap) ? rowGap : 0
  }
}

/** A grid is editable only if all its in-flow children use supported alignment. */
export function gridParentRecord(
  parent: InstanceOccurrence,
  props: Partial<SceneNode>
): NodeChange | undefined {
  if (props.layoutMode !== 'GRID') return undefined
  const supported = (value: unknown) => value === undefined || value === 'AUTO' || value === 'MIN'
  if (
    parent.children.every(
      ({ properties: child }) =>
        child.stackPositioning === 'ABSOLUTE' ||
        (supported(child.gridChildHorizontalAlign) && supported(child.gridChildVerticalAlign))
    )
  )
    return parent.properties
  // Keep the original raw tracks and child anchors for export, without reflowing them.
  props.layoutMode = 'NONE'
  props.gridTemplateColumns = []
  props.gridTemplateRows = []
  props.gridColumnGap = 0
  props.gridRowGap = 0
  return undefined
}

function cellAxis(record: NodeChange, axis: GridAxis, decoded: DecodedAxis) {
  const span = v.safeParse(uintSchema, record[axis.span] ?? 1)
  if (!span.success || span.output < 1) return undefined
  // An absent anchor leaves this axis to auto-flow. A dangling GUID is not auto-flow.
  if (record[axis.anchor] === undefined) return { start: 0, span: span.output }
  const id = v.safeParse(guidSchema, record[axis.anchor])
  if (!id.success) return undefined
  const start = decoded.indices.get(guidToString(id.output))
  return start === undefined ? undefined : { start, span: span.output }
}

export function gridPositionFromRecord(
  record: NodeChange,
  parent: NodeChange | undefined
): GridPosition | null {
  if (
    !parent ||
    record.stackPositioning === 'ABSOLUTE' ||
    GRID_AXES.every((axis) => record[axis.anchor] === undefined && record[axis.span] === undefined)
  )
    return null
  const axes = gridAxes(parent)
  if (!axes) return null
  const column = cellAxis(record, GRID_AXES[0], axes[0])
  const row = cellAxis(record, GRID_AXES[1], axes[1])
  return column && row
    ? {
        column: column.start,
        row: row.start,
        columnSpan: column.span,
        rowSpan: row.span
      }
    : null
}
