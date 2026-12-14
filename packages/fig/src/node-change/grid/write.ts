import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { GridTrack, SceneNode } from '@open-pencil/scene-graph'
import { MAX_GRID_TRACKS } from '@open-pencil/scene-graph/layout'
import { fractionalPosition } from '@open-pencil/scene-graph/order-keys'
import type { GUID } from '@open-pencil/scene-graph/primitives'

import {
  getOrCreateNodeGuid,
  resolveInstanceComponentId,
  type KiwiNodeChange,
  type SceneNodeToKiwiContext
} from '../export/context'
import { GRID_AXES, isGridMode, type GridAxis } from './fields'
import { orderedGridTracks, type TrackPosition, type TrackSizingFunction } from './read'

interface Tracks {
  columns: TrackPosition[]
  rows: TrackPosition[]
}

interface ExportGridIds {
  byNode: Map<string, Tracks>
  reserved: Set<string>
}

// A full export and a record patch both share their ID counter across all the records they write.
// A child-only patch can find the parent's saved IDs without having to rewrite its record.
const trackIdsByExport = new WeakMap<{ value: number }, ExportGridIds>()

function exportGridIds(context: SceneNodeToKiwiContext, counter: { value: number }): ExportGridIds {
  const cached = trackIdsByExport.get(counter)
  if (cached) return cached
  const reserved = new Set<string>()
  for (const node of context.graph.getAllNodes()) {
    for (const axis of GRID_AXES) {
      const raw = node.source.fig.rawNodeFields[axis.order]
      if (raw === undefined) continue
      const positions = orderedGridTracks(raw) ?? []
      for (const { id } of positions) reserved.add(guidToString(id))
    }
  }
  const ids = { byNode: new Map<string, Tracks>(), reserved }
  trackIdsByExport.set(counter, ids)
  return ids
}

function newTrackId(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  ids: ExportGridIds
): GUID {
  let id: GUID
  let key: string
  do {
    id = { sessionID: 1, localID: counter.value++ }
    key = guidToString(id)
  } while (ids.reserved.has(key) || context.assignedGuidValues?.has(key))
  context.assignedGuidValues?.add(key)
  return id
}

function frameTrackIds(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  guid: GUID
): Tracks {
  const ids = exportGridIds(context, counter)
  const cached = ids.byNode.get(node.id)
  if (cached) return cached
  const ownsTracks = node.source.id === guidToString(guid)
  const inherited = instanceTrackIds(context, counter, node)
  // An authored cell can start in an implicit track. FIG anchors require IDs,
  // so give those tracks explicit auto sizes without changing the live grid.
  let columnCount = node.gridTemplateColumns.length
  let rowCount = node.gridTemplateRows.length
  for (const child of context.graph.getChildren(node.id)) {
    const cell = child.gridPosition
    if (!cell || child.layoutPositioning === 'ABSOLUTE') continue
    if (cell.column <= MAX_GRID_TRACKS) columnCount = Math.max(columnCount, cell.column)
    if (cell.row <= MAX_GRID_TRACKS) rowCount = Math.max(rowCount, cell.row)
  }
  const positions = (
    axis: GridAxis,
    length: number,
    inheritedAxis: TrackPosition[] | undefined
  ): TrackPosition[] => {
    const raw = ownsTracks
      ? orderedGridTracks(node.source.fig.rawNodeFields[axis.order])
      : undefined
    // Inherited cells still name the definition's tracks. An instance with no saved IDs of
    // its own must use those same IDs for the corresponding tracks.
    const saved = raw ?? inheritedAxis
    const sameLength = saved?.length === length
    // Scene graph tracks have no identity of their own. Keep the saved GUID at each surviving
    // ordinal; when the axis is resized, new positions must sort after the old ones.
    return Array.from({ length }, (_, index) => ({
      id: saved?.[index]?.id ?? newTrackId(context, counter, ids),
      position: sameLength ? saved[index].position : fractionalPosition(index)
    }))
  }
  const axes = {
    columns: positions(GRID_AXES[0], columnCount, inherited?.columns),
    rows: positions(GRID_AXES[1], rowCount, inherited?.rows)
  }
  ids.byNode.set(node.id, axes)
  return axes
}

function instanceTrackIds(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode
): Tracks | undefined {
  if (node.type !== 'INSTANCE' || !node.componentId) return undefined
  const component = context.graph.getNode(resolveInstanceComponentId(context, node.componentId))
  if (component?.type !== 'COMPONENT' || component.layoutMode !== 'GRID') return undefined
  const guid = getOrCreateNodeGuid(context, component.id, counter)
  return guid && frameTrackIds(context, counter, component, guid)
}

function sizing({ sizing, value }: GridTrack): TrackSizingFunction {
  if (sizing === 'FR') return { type: 'FLEX', value }
  if (sizing === 'AUTO') return { type: 'HUG', value: 1 }
  // FIXED/FIXED follows the schema; a native fixed-track sample is unconfirmed.
  return { type: sizing, value }
}

function writeAxis(
  node: SceneNode,
  nc: KiwiNodeChange,
  axis: GridAxis,
  positions: TrackPosition[],
  reuseSaved: boolean
): void {
  if (
    !reuseSaved ||
    node.source.editedFields.includes(axis.scene) ||
    positions.length !== node[axis.scene].length
  ) {
    nc[axis.order] = { entries: positions }
    nc[axis.sizing] = {
      entries: positions.map(({ id }, index) => {
        const track = sizing(node[axis.scene][index] ?? { sizing: 'AUTO', value: 0 })
        return { id, trackSize: { minSizing: track, maxSizing: track } }
      })
    }
  }
  if (!reuseSaved || node.source.editedFields.includes(axis.gap) || node[axis.gap] !== 0) {
    nc[axis.gap] = node[axis.gap]
  }
}

function clearFrame(nc: KiwiNodeChange): void {
  for (const axis of GRID_AXES) {
    nc[axis.order] = undefined
    nc[axis.sizing] = undefined
    nc[axis.gap] = undefined
  }
}

export function writeGridFields(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  nc: KiwiNodeChange,
  guid: GUID,
  parentGuid: GUID
): void {
  const wasGrid = isGridMode(node.source.fig.layout?.stackMode)
  if (node.layoutMode === 'GRID') {
    Object.assign(nc, { stackMode: 'GRID' })
    const tracks = frameTrackIds(context, counter, node, guid)
    const reuseSaved = wasGrid && node.source.id === guidToString(guid)
    writeAxis(node, nc, GRID_AXES[0], tracks.columns, reuseSaved)
    writeAxis(node, nc, GRID_AXES[1], tracks.rows, reuseSaved)
  } else if (wasGrid) {
    if (node.source.editedFields.includes('layoutMode')) clearFrame(nc)
    // An unsupported imported grid stays as its original Kiwi record, not a linear frame.
    else Object.assign(nc, { stackMode: 'GRID' })
  }

  writeGridPosition(context, counter, node, nc, parentGuid)
}

function hasGridLine(tracks: TrackPosition[], line: number): boolean {
  return line === 0 || line - 1 in tracks
}

export function writeGridPosition(
  context: SceneNodeToKiwiContext,
  counter: { value: number },
  node: SceneNode,
  nc: KiwiNodeChange,
  parentGuid?: GUID
): void {
  const parent = node.parentId ? context.graph.getNode(node.parentId) : undefined
  const position = node.gridPosition
  if (parent?.layoutMode === 'GRID' && position && node.layoutPositioning !== 'ABSOLUTE') {
    const id = parentGuid ?? getOrCreateNodeGuid(context, parent.id, counter)
    if (!id) return
    const { columns, rows } = frameTrackIds(context, counter, parent, id)
    if (hasGridLine(columns, position.column) && hasGridLine(rows, position.row)) {
      nc.gridColumnAnchor = columns[position.column - 1]?.id
      nc.gridRowAnchor = rows[position.row - 1]?.id
      // An omitted span on a layer means one. On an override it means inherit.
      nc.gridColumnSpan = parentGuid && position.columnSpan === 1 ? undefined : position.columnSpan
      nc.gridRowSpan = parentGuid && position.rowSpan === 1 ? undefined : position.rowSpan
      return
    }
  }
  const fields = node.source.editedFields
  if (position || fields.includes('gridPosition') || fields.includes('layoutPositioning')) {
    // Setting these keys to undefined blocks fallback to stale raw anchors and spans.
    for (const axis of GRID_AXES) {
      nc[axis.anchor] = undefined
      nc[axis.span] = undefined
    }
  }
}
