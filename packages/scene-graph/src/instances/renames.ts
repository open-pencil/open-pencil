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

/** Runs `edit` and gives the ids the layers it renamed have now. */
export function trackRenames(
  graph: SceneGraph,
  edit: () => void
): { renames: ReadonlyMap<string, string>; currentId: CurrentId } {
  const renames = new Map<string, string>()
  const stop = graph.observeNodeChanges({
    before: noop,
    created: noop,
    renamed: (renamed) => followRenames(renames, renamed)
  })
  try {
    edit()
  } finally {
    stop()
  }
  return { renames, currentId: (id) => renames.get(id) ?? id }
}
