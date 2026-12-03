import { describe, expect, test } from 'bun:test'

import { deflateSync, inflateSync } from 'fflate'

import { figWriteSchema } from '@open-pencil/fig'
import { getSchemaBytes } from '@open-pencil/kiwi/fig/codec'
import {
  decodeBinarySchema,
  encodeBinarySchema,
  type Definition,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'
import { expectDefined } from '@open-pencil/test-support/assert'

const definitionOf = (schema: Schema, name: string): Definition =>
  expectDefined(schema.definitions.find((definition) => definition.name === name))

const fieldNames = (definition: Definition) => definition.fields.map((field) => field.name)

/** OpenPencil's schema less an enum value, a message field, and a struct's field. */
function olderSchema(): Schema {
  const schema = decodeBinarySchema(getSchemaBytes())
  const justify = definitionOf(schema, 'StackJustify')
  justify.fields = justify.fields.filter((field) => field.name !== 'SPACE_BETWEEN')
  const nodeChange = definitionOf(schema, 'NodeChange')
  nodeChange.fields = nodeChange.fields.filter((field) => field.name !== 'stackJustify')
  const color = definitionOf(schema, 'Color')
  color.fields = color.fields.filter((field) => field.name !== 'a')
  return schema
}

const written = (schema: Schema) =>
  decodeBinarySchema(inflateSync(figWriteSchema(deflateSync(encodeBinarySchema(schema))).deflated))

describe('the schema a write into a .fig file encodes with', () => {
  test('keeps the bytes of a file that lacks nothing, as one OpenPencil wrote', () => {
    const file = deflateSync(getSchemaBytes())
    expect(figWriteSchema(file).deflated).toBe(file)
  })

  test('adds the enum values and message fields an older file lacks, at their numbers', () => {
    const ours = decodeBinarySchema(getSchemaBytes())
    const schema = written(olderSchema())
    for (const [definition, field] of [
      ['StackJustify', 'SPACE_BETWEEN'],
      ['NodeChange', 'stackJustify']
    ] as const)
      expect(definitionOf(schema, definition).fields.find((f) => f.name === field)?.value).toBe(
        expectDefined(definitionOf(ours, definition).fields.find((f) => f.name === field)).value
      )
  })

  test('keeps every type the file declares where it was, and its structs as they were', () => {
    const file = olderSchema()
    const schema = written(file)
    expect(schema.definitions.slice(0, file.definitions.length).map((d) => d.name)).toEqual(
      file.definitions.map((d) => d.name)
    )
    expect(fieldNames(definitionOf(schema, 'Color'))).toEqual(['r', 'g', 'b'])
  })

  test('adds a type the file lacks after the types it has, with the fields that use it', () => {
    const file = decodeBinarySchema(getSchemaBytes())
    file.definitions = file.definitions.filter((definition) => definition.name !== 'StackJustify')
    // Only messages use the type, so the older file drops fields without changing a struct.
    for (const definition of file.definitions) {
      const uses = definition.fields.some((field) => field.type === 'StackJustify')
      if (uses) expect(definition.kind).toBe('MESSAGE')
      definition.fields = definition.fields.filter((field) => field.type !== 'StackJustify')
    }
    const schema = written(file)
    const names = schema.definitions.map((definition) => definition.name)
    expect(names.slice(0, file.definitions.length)).toEqual(file.definitions.map((d) => d.name))
    expect(names.indexOf('StackJustify')).toBeGreaterThanOrEqual(file.definitions.length)
    expect(fieldNames(definitionOf(schema, 'NodeChange'))).toContain('stackJustify')
  })
})
