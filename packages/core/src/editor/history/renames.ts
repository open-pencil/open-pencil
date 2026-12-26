import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  followRenames as composeRenames,
  renameKeptOverrides,
  renameRemovedCopies
} from '@open-pencil/scene-graph/instances'

import type { Side } from './records'

/** One `SceneGraph.renameNodes` call: each renamed layer's old and new id. */
export type RenameBatch = Array<[from: string, to: string]>

/** What each batch renames on the way to `side`, in the order to apply them. */
export function renamesTowards(renames: readonly RenameBatch[], side: Side): Map<string, string>[] {
  if (side === 'after') {
    return renames.map((batch) => new Map(batch))
  }
  return renames.toReversed().map((batch) => new Map(batch.map(([from, to]) => [to, from])))
}

/** The ids renamed layers have on `side`, by the ids they have on the other. */
export function idsOnSide(
  renames: readonly RenameBatch[],
  side: Side
): ReadonlyMap<string, string> {
  const ids = new Map<string, string>()
  for (const renamed of renamesTowards(renames, side)) {
    composeRenames(ids, renamed)
  }
  return ids
}

/** Moves what switches kept for renamed layers, and the copies removed in them, to `side`'s ids. */
export function followRenames(
  graph: SceneGraph,
  renames: readonly RenameBatch[],
  side: Side
): void {
  for (const renamed of renamesTowards(renames, side)) {
    renameKeptOverrides(graph, renamed)
    renameRemovedCopies(graph, renamed)
  }
}
