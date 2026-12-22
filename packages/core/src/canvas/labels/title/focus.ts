import type { SceneGraph } from '@open-pencil/scene-graph'

/** What decides whether a title shows the buttons kept for hover. */
export interface TitleFocusInputs {
  hoveredNodeId: string | null
  hoveredTitleRow: string | null
  selectedIds: ReadonlySet<string>
}

/**
 * Whether a layer's title shows the buttons kept for hover: the layer is selected, or the pointer
 * is on it, on anything inside it, or on the strip those buttons take once shown.
 */
export function showsTitleHoverButtons(
  graph: SceneGraph,
  { hoveredNodeId, hoveredTitleRow, selectedIds }: TitleFocusInputs,
  nodeId: string
): boolean {
  if (hoveredTitleRow === nodeId || selectedIds.has(nodeId)) return true
  return !!hoveredNodeId && graph.isWithin(hoveredNodeId, nodeId)
}
