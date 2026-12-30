import type { Schema } from './schema'

/**
 * `schema` with what `additions` declares and it lacks: the types it has no definition of, and the
 * message fields and enum values whose names and numbers it has not used. Nothing `schema`
 * declares is renumbered or moved, so bytes written with it read the same with the result. A
 * struct stays as `schema` declares it, because a struct's fields are written in order without
 * numbers: a value for a field only `additions`'s struct has is not written. `null` when `schema`
 * lacks nothing.
 */
export function widenSchema(schema: Schema, additions: Schema): Schema | null {
  const definitions = schema.definitions.map((definition) => ({
    ...definition,
    fields: [...definition.fields]
  }))
  const byName = new Map(definitions.map((definition) => [definition.name, definition]))
  let widened = false
  for (const definition of additions.definitions) {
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
  return widened ? { ...schema, definitions } : null
}
