import { missingComponentIds } from '@open-pencil/fig/node-change'
import type { SceneGraph } from '@open-pencil/scene-graph'

/** Figma shows whatever record holds the GUID an instance names, so no other record may take it. */
export function claimMissingComponentGuids(
  graph: SceneGraph,
  assignedGuidValues: Set<string>,
  resourceIds: ReadonlySet<string>,
  archiveRecordIds: ReadonlySet<string>,
  recordOwners: ReadonlyMap<string, string> | undefined
): ReadonlySet<string> {
  const isArchived = (id: string) => {
    const owner = recordOwners?.get(id)
    return owner === undefined ? archiveRecordIds.has(id) : graph.nodes.has(owner)
  }
  const missing = new Set(
    missingComponentIds(graph).filter(
      (id) =>
        !graph.nodes.has(id) &&
        !assignedGuidValues.has(id) &&
        !resourceIds.has(id) &&
        !isArchived(id)
    )
  )
  for (const id of missing) {
    assignedGuidValues.add(id)
  }
  return missing
}
