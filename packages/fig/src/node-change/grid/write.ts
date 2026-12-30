import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { GridTrack, SceneNode } from '@open-pencil/scene-graph'
import { instanceLayerSource } from '@open-pencil/scene-graph/instances'
import { fractionalPosition } from '@open-pencil/scene-graph/order-keys'
import type { GUID } from '@open-pencil/scene-graph/primitives'

import {
  claimNewGuid,
  getOrCreateNodeGuid,
  type KiwiNodeChange,
  type SceneNodeToKiwiContext
} from '../export/context'
import type { SavedFields } from '../export/saved-fields'
import { GRID_AXES, GRID_AXIS_NAMES, GRID_CELL_FIELDS, GRID_FRAME_FIELDS } from './fields'
import type { GridAxis } from './fields'
import { orderedGridTracks, type TrackPosition, type TrackSizingFunction } from './read'

/** The tracks each grid of one write is saved with, by the grid's ID. */
export type GridTrackIds = Map<string, Record<GridAxis, TrackPosition[]>>

/** Whether a layer's file saved it as a grid the scene cannot hold, which is written back as is. */
function keepsSavedGrid(node: SceneNode): boolean {
  return (
    node.layoutMode !== 'GRID' &&
    node.source.fig.layout?.stackMode === 'GRID' &&
    !node.source.editedFields.includes('layoutMode')
  )
}

/**
 * The grid whose tracks a copy's records name: Figma saves an instance, and claims on the layers
 * in it, with the IDs of the component's own tracks.
 */
function trackSource(context: SceneNodeToKiwiContext, node: SceneNode): SceneNode {
  const seen = new Set<string>()
  let source = node
  while (!seen.has(source.id)) {
    seen.add(source.id)
    const next = source.componentId
      ? context.graph.getNode(source.componentId)
      : instanceLayerSource(context.graph, source)
    if (next?.layoutMode !== 'GRID') break
    source = next
  }
  return source
}

/**
 * The IDs a grid's tracks are saved under. The scene's tracks have none, so each place keeps the
 * one its file gave it; a grid with more or fewer tracks than its file orders them anew.
 */
function trackIds(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode
): Record<GridAxis, TrackPosition[]> {
  const source = trackSource(context, node)
  const known = context.gridTrackIds.get(source.id)
  if (known) return known
  const guid = getOrCreateNodeGuid(context, source.id, counter)
  // A duplicate keeps the fields its original was read with, but not the original's identity.
  const saved = guid && source.source.id === guidToString(guid) && source.source.fig.rawNodeFields
  const layout = context.gridLayout(source)
  const positions = (axis: GridAxis): TrackPosition[] => {
    const own = (saved && orderedGridTracks(saved[GRID_AXES[axis].order])) || []
    const { length } = layout.tracks[axis]
    return Array.from({ length }, (_, index) => ({
      id: own.at(index)?.id ?? claimNewGuid(1, counter, context.assignedGuidValues),
      position: own.length === length ? own[index].position : fractionalPosition(index)
    }))
  }
  const ids = { column: positions('column'), row: positions('row') }
  context.gridTrackIds.set(source.id, ids)
  return ids
}

function trackSizing({ sizing, value }: GridTrack): TrackSizingFunction {
  if (sizing === 'FR') return { type: 'FLEX', value }
  return sizing === 'AUTO' ? { type: 'HUG', value: 1 } : { type: 'FIXED', value }
}

/** A grid's track sizes, which its own record and an instance's claims both write. */
export function writeGridSizing(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  nc: KiwiNodeChange
): void {
  if (node.layoutMode !== 'GRID') return
  const ids = trackIds(context, counter, node)
  const { tracks } = context.gridLayout(node)
  const component = context.gridLayout(trackSource(context, node)).tracks
  for (const axis of GRID_AXIS_NAMES) {
    nc[GRID_AXES[axis].sizing] = {
      // A copy that hides layers can show fewer automatic rows, but names all its component has.
      entries: component[axis].map((track, index) => {
        const sizing = trackSizing(tracks[axis].at(index) ?? track)
        return { id: ids[axis][index].id, trackSize: { minSizing: sizing, maxSizing: sizing } }
      })
    }
  }
}

function writeGrid(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  nc: KiwiNodeChange,
  saved: SavedFields
): void {
  writeGridSizing(context, counter, node, nc)
  const ids = trackIds(context, counter, node)
  for (const axis of GRID_AXIS_NAMES) {
    const { order, gap } = GRID_AXES[axis]
    nc[order] = { entries: ids[axis] }
    if (node[gap] !== 0 || saved.has(gap)) nc[gap] = node[gap]
  }
  if (node.gridAutoTracks !== 'NONE' || saved.has('gridAutoTracks'))
    nc.gridAutoTracks = node.gridAutoTracks
  const flows = node.gridItemsPositioning === 'ROW_AUTO_FLOW'
  if (flows || saved.has('gridReflowEnabled')) nc.gridReflowEnabled = flows
}

/**
 * The cell of a layer in `grid`. Figma leaves a layer without one where it was, so a layer the
 * grid placed by itself is saved in the cell it shows in, unless the whole grid flows.
 */
function writeCell(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  grid: SceneNode,
  node: SceneNode,
  nc: KiwiNodeChange
): void {
  const cell = context.gridLayout(grid).cells.get(node.id) ?? node.gridPosition
  if (!cell) return
  const ids = trackIds(context, counter, grid)
  const anchors: Partial<Record<GridAxis, GUID>> = {
    column: ids.column.at(cell.column - 1)?.id,
    row: ids.row.at(cell.row - 1)?.id
  }
  const placed = grid.gridItemsPositioning === 'MANUAL' && cell.column > 0 && cell.row > 0
  for (const axis of GRID_AXIS_NAMES) {
    const { anchor, span, cellSpan } = GRID_AXES[axis]
    if (placed && anchors.column && anchors.row) nc[anchor] = anchors[axis]
    if (cell[cellSpan] !== 1) nc[span] = cell[cellSpan]
  }
}

/** Writes a layer's grid and its cell in the grid around it over what its file saved of them. */
export function writeGridFields(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  nc: KiwiNodeChange,
  saved: SavedFields
): void {
  if (node.layoutMode === 'GRID') writeGrid(context, counter, node, nc, saved)
  if (!keepsSavedGrid(node)) saved.supersede(...GRID_FRAME_FIELDS)
  if (node.gridChildHorizontalAlign !== 'AUTO')
    nc.gridChildHorizontalAlign = node.gridChildHorizontalAlign
  if (node.gridChildVerticalAlign !== 'AUTO')
    nc.gridChildVerticalAlign = node.gridChildVerticalAlign
  const parent = node.parentId ? context.graph.getNode(node.parentId) : undefined
  if (parent && keepsSavedGrid(parent)) return
  saved.supersede(...GRID_CELL_FIELDS)
  if (parent?.layoutMode === 'GRID') writeCell(context, counter, parent, node, nc)
}
