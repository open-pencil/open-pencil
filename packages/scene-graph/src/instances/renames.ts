import { noop } from 'es-toolkit/function'

import type { SceneGraph } from '../graph'

/** The id a layer has now, given the one it had before an edit. */
export type CurrentId = (id: string) => string

/** Adds what one `SceneGraph.renameNodes` call renamed to `current`, which gives ids by old ids. */
export function followRenames(
  current: Map<string, string>,
  renames: ReadonlyMap<string, string>
): void {
  const reached = new Set(current.values())
  for (const [original, id] of current) {
    current.set(original, renames.get(id) ?? id)
  }
  for (const [from, to] of renames) {
    if (!reached.has(from) && !current.has(from)) {
      current.set(from, to)
    }
  }
}

/**
 * Runs `edit` and gives the ids the layers it renamed have now. An edit of several steps reads
 * the ids it holds through the function it gets, as an earlier step can rename a later one's layers.
 */
export function trackRenames(
  graph: SceneGraph,
  edit: (currentId: CurrentId) => void
): { renames: ReadonlyMap<string, string>; currentId: CurrentId } {
  const renames = new Map<string, string>()
  const currentId: CurrentId = (id) => renames.get(id) ?? id
  const stop = graph.observeNodeChanges({
    before: noop,
    created: noop,
    renamed: (renamed) => followRenames(renames, renamed)
  })
  try {
    edit(currentId)
  } finally {
    stop()
  }
  return { renames, currentId }
}
