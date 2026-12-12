import type { SceneNode } from '@open-pencil/scene-graph'
import { paintShows } from '@open-pencil/scene-graph/paints'
import { regionFills } from '@open-pencil/scene-graph/vector-network'

/** Background blur is visible through the layer's painted fills, not its bare outline. */
export function hasBackdropBlurFill(node: SceneNode): boolean {
  return (
    node.fills.some(paintShows) ||
    regionFills(node.vectorNetwork).some(paintShows) ||
    (node.type === 'TEXT' && node.styleRuns.some((run) => run.style.fills?.some(paintShows)))
  )
}
