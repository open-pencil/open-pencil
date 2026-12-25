import { expectDefined } from '#test-support/assert'
import { guid } from '#test-support/fig/guid'

import { FigBlobTable, sceneNodeToKiwi } from '@open-pencil/fig/node-change'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

type ExportOptions = NonNullable<Parameters<typeof sceneNodeToKiwi>[6]>

/**
 * The records a `.fig` export writes for `node` and the layers under it, as the first child of a
 * page (1:1) whose file's next free local ID is 2. A test that reads the ID counter or the blobs
 * calls `sceneNodeToKiwi` itself.
 */
export function layerRecords(graph: SceneGraph, node: SceneNode, options: ExportOptions = {}) {
  return sceneNodeToKiwi(node, guid(1), 0, { value: 2 }, graph, new FigBlobTable(), options)
}

/** The record a `.fig` export writes for `node` itself. */
export function layerRecord(graph: SceneGraph, node: SceneNode, options?: ExportOptions) {
  return expectDefined(layerRecords(graph, node, options)[0], `record of ${node.name}`)
}
