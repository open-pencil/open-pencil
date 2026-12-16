import { nativeTypes, type Definition, type Field, type Schema } from './schema'
import { error, quote } from './util'

export function findDefinition(schema: Schema, name: string): Definition | null {
  return schema.definitions.find((definition) => definition.name === name) ?? null
}

export function findField(schema: Schema, definitionName: string, fieldName: string): Field | null {
  return (
    findDefinition(schema, definitionName)?.fields.find((field) => field.name === fieldName) ?? null
  )
}

export function expectFieldNumber(
  schema: Schema,
  definitionName: string,
  fieldName: string,
  expectedValue: number
): void {
  const field = findField(schema, definitionName, fieldName)
  if (!field) {
    throw new Error(`Missing field ${definitionName}.${fieldName}`)
  }
  if (field.value !== expectedValue) {
    throw new Error(
      `Expected ${definitionName}.${fieldName} to use field ${expectedValue}, got ${field.value}`
    )
  }
}

export function expectEnumValue(
  schema: Schema,
  enumName: string,
  memberName: string,
  expectedValue: number
): void {
  const definition = findDefinition(schema, enumName)
  if (!definition) {
    throw new Error(`Missing enum ${enumName}`)
  }
  if (definition.kind !== 'ENUM') {
    throw new Error(`${enumName} is a ${definition.kind}, not an enum`)
  }
  const field = definition.fields.find((candidate) => candidate.name === memberName)
  if (!field) {
    throw new Error(`Missing enum member ${enumName}.${memberName}`)
  }
  if (field.value !== expectedValue) {
    throw new Error(
      `Expected ${enumName}.${memberName} to use value ${expectedValue}, got ${field.value}`
    )
  }
}

export function validateSchema(schema: Schema): void {
  const definitions = new Map<string, Definition>()
  for (const definition of schema.definitions) {
    const { name, line, column } = definition
    if (nativeTypes.includes(name) || definitions.has(name))
      error('The type ' + quote(name) + ' is defined twice', line, column)
    if (name === 'ByteBuffer' || name === 'package' || name === '__proto__')
      error('The type name ' + quote(name) + ' is reserved', line, column)
    definitions.set(name, definition)
  }
  for (const definition of definitions.values()) validateFields(definition, definitions)

  // By-value struct cycles recurse without consuming a byte. Arrays carry their own count.
  const visiting = new Set<Definition>()
  const checked = new Set<Definition>()
  function visit(definition: Definition | undefined): void {
    if (definition?.kind !== 'STRUCT' || checked.has(definition)) return
    if (visiting.has(definition))
      error(
        'Recursive nesting of ' + quote(definition.name) + ' is not allowed',
        definition.line,
        definition.column
      )
    visiting.add(definition)
    for (const field of definition.fields) {
      if (!field.isArray && field.type !== null) visit(definitions.get(field.type))
    }
    visiting.delete(definition)
    checked.add(definition)
  }
  for (const definition of definitions.values()) visit(definition)
}

function validateFields(
  definition: Definition,
  definitions: ReadonlyMap<string, Definition>
): void {
  const names = new Set<string>()
  const values = new Set<number>()
  for (const { name, type, value, line, column } of definition.fields) {
    if (name === '__proto__') error('Reserved field name ' + quote(name), line, column)
    if (names.has(name))
      error(
        'The field ' + quote(name) + ' is defined twice in ' + quote(definition.name),
        line,
        column
      )
    names.add(name)
    if (
      definition.kind !== 'ENUM' &&
      (type === null || (!nativeTypes.includes(type) && !definitions.has(type)))
    )
      error('Invalid type for field ' + quote(name), line, column)
    // A struct's fields are positional, and enum members may share a value.
    if (definition.kind !== 'MESSAGE') continue
    if (value <= 0) error('The id for field ' + quote(name) + ' must be positive', line, column)
    if (values.has(value)) error('The id for field ' + quote(name) + ' is used twice', line, column)
    values.add(value)
  }
}
