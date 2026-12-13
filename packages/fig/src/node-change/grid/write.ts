import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { GridTrack, SceneNode } from '@open-pencil/scene-graph'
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
  const positions = (
    axis: GridAxis,
    inheritedAxis: TrackPosition[] | undefined
  ): TrackPosition[] => {
    const raw = ownsTracks
      ? orderedGridTracks(node.source.fig.rawNodeFields[axis.order])
      : undefined
    // Inherited cells still name the definition's tracks. An instance with no saved IDs of
    // its own must use those same IDs for the corresponding tracks.
    const saved = raw ?? inheritedAxis
    const sameLength = saved?.length === node[axis.scene].length
    // Scene graph tracks have no identity of their own. Keep the saved GUID at each surviving
    // ordinal; when the axis is resized, new positions must sort after the old ones.
    return node[axis.scene].map((_, index) => ({
      id: saved?.[index]?.id ?? newTrackId(context, counter, ids),
      position: sameLength ? saved[index].position : fractionalPosition(index)
    }))
  }
  const axes = {
    columns: positions(GRID_AXES[0], inherited?.columns),
    rows: positions(GRID_AXES[1], inherited?.rows)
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
  if (!reuseSaved || node.source.editedFields.includes(axis.scene)) {
    nc[axis.order] = { entries: positions }
    nc[axis.sizing] = {
      entries: positions.map(({ id }, index) => {
        const track = sizing(node[axis.scene][index])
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

  const parent = node.parentId ? context.graph.getNode(node.parentId) : undefined
  const position = node.gridPosition
  if (parent?.layoutMode === 'GRID' && position && node.layoutPositioning !== 'ABSOLUTE') {
    const { columns, rows } = frameTrackIds(context, counter, parent, parentGuid)
    const column = position.column - 1
    const row = position.row - 1
    if (column in columns && row in rows) {
      nc.gridColumnAnchor = columns[column].id
      nc.gridRowAnchor = rows[row].id
      nc.gridColumnSpan = position.columnSpan > 1 ? position.columnSpan : undefined
      nc.gridRowSpan = position.rowSpan > 1 ? position.rowSpan : undefined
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
