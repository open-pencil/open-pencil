import { figmaSchema } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

/** A value of a schema type: every field of a struct, and a message or list with nothing in it. */
function valueOfType(type: string | null): unknown {
  if (type === 'string') return 'a'
  if (type === 'bool') return false
  const definition = figmaSchema.definitions.find(({ name }) => name === type)
  if (!definition) return 1
  if (definition.kind === 'ENUM') return definition.fields[0].name
  if (definition.kind === 'MESSAGE') return {}
  return Object.fromEntries(definition.fields.map((field) => [field.name, valueOfField(field)]))
}

type Field = (typeof figmaSchema.definitions)[number]['fields'][number]

const valueOfField = ({ type, isArray }: Field): unknown => (isArray ? [] : valueOfType(type))

/** A value the file format accepts for each of these record fields. */
export function recordFieldValues(keys: readonly (keyof NodeChange)[]): Partial<NodeChange> {
  const record = figmaSchema.definitions.find(({ name }) => name === 'NodeChange')
  return Object.fromEntries(
    keys.map((key) => {
      const field = record?.fields.find(({ name }) => name === key)
      if (!field) throw new Error(`The schema has no record field ${key}`)
      return [key, valueOfField(field)]
    })
  )
}
