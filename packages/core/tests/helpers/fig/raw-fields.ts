import type { SceneNode } from '@open-pencil/scene-graph'

/**
 * Sets raw `.fig` fields on a layer by replacing its record: a layer without any shares the
 * frozen empty record, so its fields are never written in place.
 */
export function setRawFields(node: SceneNode, fields: Record<string, unknown>): void {
  node.source.fig.rawNodeFields = { ...node.source.fig.rawNodeFields, ...fields }
}
