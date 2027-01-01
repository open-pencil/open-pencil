import { resolvePlayState, type InstanceState, type PlayStateResolver } from '@open-pencil/core'
import { behaviourControls, openedControls, type ControlModel } from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { isOverlayKind } from '@open-pencil/scene-graph/behaviours'

import { openState } from './state'

/** An island's controls, and the layers they are found in. */
export interface IslandModel {
  controls: Map<string, ControlModel>
  /**
   * The island's layers with every overlay shown open, or as they are shown when it holds none:
   * where controls only open content holds are.
   */
  graph: SceneGraph
}

/**
 * The controls below `rootId`, by layer path: as the document draws them, with what their
 * overlays draw only while open, found through the same state-to-design resolution preview
 * shows them with. An overlay may draw its content, and the items and controls in it, only in
 * its Open variant; an overlay inside open content, as a select in a dialog, opens in the next
 * pass. `shown` is how interactions show the island's instances, whose variants may hold controls
 * the document does not draw.
 */
export function islandModel(
  document: SceneGraph,
  rootId: string,
  shown: ReadonlyMap<string, InstanceState> = new Map(),
  resolve: PlayStateResolver = (states) => resolvePlayState(document, rootId, states)
): IslandModel {
  const graph = shown.size > 0 ? resolve(shown) : document
  // Each control as it is drawn where it is first found: in the document, or in the open
  // content of an overlay that is itself still closed, so it starts as that content draws it.
  const designed = behaviourControls(graph, rootId)
  let found = designed
  let opened = graph
  const open = new Map(shown)
  const seen = new Set<string>()
  for (;;) {
    const overlays = [...found.values()].filter(
      (control) => isOverlayKind(control.kind) && !seen.has(control.path)
    )
    if (overlays.length === 0) break
    for (const overlay of overlays) {
      seen.add(overlay.path)
      open.set(overlay.path, openState(overlay))
    }
    opened = resolve(open)
    found = behaviourControls(opened, rootId)
    for (const [path, control] of found) if (!designed.has(path)) designed.set(path, control)
  }
  return {
    controls: opened === graph ? designed : openedControls(designed, found),
    graph: opened
  }
}
