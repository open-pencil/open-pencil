import { deflateSync, inflateSync } from 'fflate'

import { getCompiledSchema, getSchemaBytes } from '@open-pencil/kiwi/fig/codec'
import {
  ByteBuffer,
  compileSchema,
  decodeBinarySchema,
  encodeBinarySchema
} from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { hasMotionRecords } from '@open-pencil/scene-graph/motion'

type FigSchema = ReturnType<typeof decodeBinarySchema>

/** Whether a schema can write keyframe tracks: one saved before Figma Motion cannot. */
function writesKeyframes(schema: FigSchema): boolean {
  const nodeType = schema.definitions.find((definition) => definition.name === 'NodeType')
  return nodeType?.fields.some((field) => field.name === 'KEYFRAME_TRACK') ?? false
}

/**
 * The file's schema with what OpenPencil's adds: its types the file lacks, and the message fields
 * and enum values whose names and numbers the file has not used. Every field the file's records
 * hold keeps its number, and a struct the file has keeps its own fields, as a struct's are written
 * in order.
 */
function widenedSchema(file: FigSchema, ours: FigSchema): FigSchema {
  const definitions = file.definitions.map((definition) => ({
    ...definition,
    fields: [...definition.fields]
  }))
  const byName = new Map(definitions.map((definition) => [definition.name, definition]))
  for (const definition of ours.definitions) {
    const existing = byName.get(definition.name)
    if (!existing) {
      definitions.push(structuredClone(definition))
      continue
    }
    if (existing.kind !== definition.kind || existing.kind === 'STRUCT') continue
    const names = new Set(existing.fields.map((field) => field.name))
    const numbers = new Set(existing.fields.map((field) => field.value))
    for (const field of definition.fields)
      if (!names.has(field.name) && !numbers.has(field.value)) existing.fields.push({ ...field })
  }
  return { ...file, definitions }
}

/**
 * The schema a write encodes with and embeds. A document from a .fig file keeps that file's own:
 * Figma's has more types and fields than OpenPencil's, and the records it keeps read as they were
 * saved. When its layers animate and the file predates Figma Motion, it takes OpenPencil's keyframe
 * records beside its own.
 */
export function exportSchema(graph: SceneGraph): {
  compiled: ReturnType<typeof getCompiledSchema>
  schemaDeflated: Uint8Array
} {
  if (graph.figSchemaDeflated) {
    const schemaBytes = inflateSync(graph.figSchemaDeflated)
    const figSchema = decodeBinarySchema(new ByteBuffer(schemaBytes))
    const animates = [...graph.nodes.values()].some(hasMotionRecords)
    if (animates && !writesKeyframes(figSchema)) {
      const widened = widenedSchema(figSchema, decodeBinarySchema(getSchemaBytes()))
      return {
        compiled: compileSchema(widened) as ReturnType<typeof getCompiledSchema>,
        schemaDeflated: deflateSync(encodeBinarySchema(widened))
      }
    }
    return {
      compiled: compileSchema(figSchema) as ReturnType<typeof getCompiledSchema>,
      schemaDeflated: graph.figSchemaDeflated
    }
  }
  return { compiled: getCompiledSchema(), schemaDeflated: deflateSync(getSchemaBytes()) }
}
