import { describe, expect, test } from 'bun:test'

import { deflateSync, inflateSync } from 'fflate'

import { figWriteSchema } from '@open-pencil/fig'
import { figmaSchema } from '@open-pencil/kiwi/fig'
import {
  decodeBinarySchema,
  encodeBinarySchema,
  findField,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'
import { expectDefined } from '@open-pencil/test-support/assert'

/** OpenPencil's schema less `StackJustify.SPACE_BETWEEN`, as a file saved before Figma had it. */
function olderSchema(): Schema {
  const schema = structuredClone(figmaSchema)
  const justify = expectDefined(schema.definitions.find((d) => d.name === 'StackJustify'))
  justify.fields = justify.fields.filter((field) => field.name !== 'SPACE_BETWEEN')
  return schema
}

describe('the schema a write into a .fig file encodes with', () => {
  test('keeps the bytes of a file that lacks nothing, as one OpenPencil wrote', () => {
    const file = deflateSync(encodeBinarySchema(figmaSchema))
    expect(figWriteSchema(file).deflated).toBe(file)
  })

  test('adds the values an older file lacks, at their numbers, to what it embeds', () => {
    const { schema, deflated } = figWriteSchema(deflateSync(encodeBinarySchema(olderSchema())))
    const expected = expectDefined(findField(figmaSchema, 'StackJustify', 'SPACE_BETWEEN')).value
    for (const written of [schema, decodeBinarySchema(inflateSync(deflated))])
      expect(findField(written, 'StackJustify', 'SPACE_BETWEEN')?.value).toBe(expected)
  })
})
