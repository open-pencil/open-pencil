import { figCheckpointNewLayers, figCheckpointRecords } from '@open-pencil/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { readerCheckpoint } from '#core/kiwi/fig/session/document-state'

/** The layer each archive record became, by record GUID, and the record each such layer is. */
export interface ArchiveRecords {
  byGuid: ReadonlyMap<string, string>
  byNode: ReadonlyMap<string, string>
  /** Records a component loop repair left out, which have no layer to keep them. */
  dropped: readonly string[]
  /** Layers a load built for records other layers keep, which the save writes as new records. */
  newLayers: readonly string[]
  /** Kept main components that instances on pages not loaded yet still use. */
  keptUsedUnloaded?: ReadonlySet<string>
}

export function archiveRecords(graph: SceneGraph): ArchiveRecords | null {
  const checkpoint = readerCheckpoint(graph)
  if (!checkpoint) return null
  const byGuid = figCheckpointRecords(checkpoint)
  return {
    byGuid,
    byNode: new Map([...byGuid].map(([guid, nodeId]) => [nodeId, guid])),
    dropped: checkpoint.droppedRecordIds ?? [],
    newLayers: figCheckpointNewLayers(checkpoint)
  }
}
