import { getNodeEditCapability, ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { slotInsertionRefusal } from '#core/figma-api/slots'

/**
 * Why new layers cannot go under `parentId`, or null when they can. Read before a tool pays
 * for what it places there, so a refused parent costs nothing.
 */
export function parentRefusal(figma: FigmaAPI, parentId: string, tool: string): string | null {
  const graph = graphOf(figma)
  const parent = graph.getNode(parentId)
  if (!parent) return `Parent ${parentId} not found`
  if (!graph.isContainer(parentId)) {
    return `Parent ${parentId} (${parent.type}) cannot hold layers; use a frame, group, or page`
  }
  const capability = getNodeEditCapability(graph, parentId)
  if (!capability.editable) {
    return new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey).message
  }
  return slotInsertionRefusal(graph, parentId, tool)
}
