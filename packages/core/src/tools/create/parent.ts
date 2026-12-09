import * as v from 'valibot'

import type { SceneGraph } from '@open-pencil/scene-graph'

import { getNodeEditCapability, ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import { slotInsertionRefusal } from '#core/figma-api/slots'
import { layoutPosition } from '#core/tools/schema'

/**
 * The inputs of a tool that makes one frame of new layers: its name, `nameDefault` when not
 * given, and where it goes.
 */
export function frameInsertionInput(nameDefault: string) {
  return {
    name: v.optional(
      v.pipe(v.string(), v.description(`Name for the created frame (default: ${nameDefault})`))
    ),
    parent_id: v.optional(
      v.pipe(v.string(), v.description('Parent node ID (default: the current page)'))
    ),
    x: v.optional(layoutPosition('X position')),
    y: v.optional(layoutPosition('Y position'))
  }
}

/**
 * Why `method` cannot put new layers under `parentId`, or null, changing nothing: for a tool that
 * checks before work it cannot take back, such as a paid generation or a page load.
 */
export function insertionRefusal(
  graph: SceneGraph,
  parentId: string,
  method: string
): string | null {
  const parent = graph.getNode(parentId)
  if (!parent) return `Parent ${parentId} not found`
  if (!graph.isContainer(parentId)) {
    return `Parent ${parentId} (${parent.type}) cannot hold layers; use a frame, group, or page`
  }
  const capability = getNodeEditCapability(graph, parentId)
  if (!capability.editable) {
    return new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey).message
  }
  return slotInsertionRefusal(graph, parentId, method)
}
