import { deflateSync } from 'fflate'

import { figWriteSchema } from '@open-pencil/fig'
import { getCompiledSchema, getSchemaBytes } from '@open-pencil/kiwi/fig/codec'
import { compileSchema } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph } from '@open-pencil/scene-graph'

/**
 * The schema a write encodes with and embeds. A document from a .fig file keeps that file's own:
 * Figma's has more types and fields than OpenPencil's, and the records it keeps read as they were
 * saved. When the file predates values OpenPencil writes, such as Figma Motion's keyframe records,
 * it takes them beside its own (`figWriteSchema`).
 */
export function exportSchema(graph: SceneGraph): {
  compiled: ReturnType<typeof getCompiledSchema>
  schemaDeflated: Uint8Array
} {
  if (graph.figSchemaDeflated) {
    const { schema, deflated } = figWriteSchema(graph.figSchemaDeflated)
    return {
      compiled: compileSchema(schema) as ReturnType<typeof getCompiledSchema>,
      schemaDeflated: deflated
    }
  }
  return { compiled: getCompiledSchema(), schemaDeflated: deflateSync(getSchemaBytes()) }
}
