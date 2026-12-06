import { deflateSync, inflateSync } from 'fflate'

import { getSchemaBytes } from '@open-pencil/kiwi/fig/codec'
import {
  ByteBuffer,
  decodeBinarySchema,
  encodeBinarySchema,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'

/**
 * The file's schema with what OpenPencil's adds: its types the file lacks, and the message fields
 * and enum values whose names and numbers the file has not used. Every field the file's records
 * hold keeps its number and every type its index, and a struct the file has keeps its own fields,
 * as a struct's are written in order. `null` when the file lacks nothing.
 */
function widenedSchema(file: Schema, ours: Schema): Schema | null {
  const definitions = file.definitions.map((definition) => ({
    ...definition,
    fields: [...definition.fields]
  }))
  const byName = new Map(definitions.map((definition) => [definition.name, definition]))
  let widened = false
  for (const definition of ours.definitions) {
    const existing = byName.get(definition.name)
    if (!existing) {
      definitions.push(structuredClone(definition))
      widened = true
      continue
    }
    if (existing.kind !== definition.kind || existing.kind === 'STRUCT') continue
    const names = new Set(existing.fields.map((field) => field.name))
    const numbers = new Set(existing.fields.map((field) => field.value))
    for (const field of definition.fields) {
      if (names.has(field.name) || numbers.has(field.value)) continue
      existing.fields.push({ ...field })
      numbers.add(field.value)
      widened = true
    }
  }
  return widened ? { ...file, definitions } : null
}

/**
 * The schema a write into a `.fig` file encodes with and embeds, decoded and deflated. A file's
 * schema lacks what Figma had not shipped when it was saved and what only OpenPencil writes, such
 * as `StackJustify.SPACE_BETWEEN` in an older file or keyframe records before Figma Motion, so it
 * takes those from OpenPencil's. The writer cannot know which values an edit will need before it
 * encodes, so the file always takes all of them: a file from Figma gets OpenPencil's additions on
 * every save, and only a file that lacks nothing, such as one OpenPencil wrote, keeps its bytes.
 */
export function figWriteSchema(schemaDeflated: Uint8Array): {
  schema: Schema
  deflated: Uint8Array
} {
  const file = decodeBinarySchema(new ByteBuffer(inflateSync(schemaDeflated)))
  const widened = widenedSchema(file, decodeBinarySchema(getSchemaBytes()))
  if (!widened) return { schema: file, deflated: schemaDeflated }
  return { schema: widened, deflated: deflateSync(encodeBinarySchema(widened)) }
}
