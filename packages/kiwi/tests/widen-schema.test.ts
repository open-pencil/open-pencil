import { describe, expect, test } from 'bun:test'

import {
  compileSchema,
  findDefinition,
  parseSchema,
  widenSchema,
  type RuntimeMessage,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'
import { expectDefined } from '@open-pencil/test-support/assert'

const older = parseSchema(`
enum Kind { CARD = 1; }
struct Point { float x; float y; }
message Item { uint id = 1; Kind kind = 2; Point at = 3; }
`)

const newer = parseSchema(`
enum Kind { CARD = 1; BADGE = 2; CHIP = 3; }
enum Shape { ROUND = 1; }
struct Point { float x; float y; float z; }
message Item { uint id = 1; Kind kind = 2; Point at = 3; string name = 4; Shape shape = 5; }
`)

const fields = (schema: Schema, name: string) =>
  expectDefined(findDefinition(schema, name)).fields.map((field) => `${field.name}=${field.value}`)

const widened = expectDefined(widenSchema(older, newer))

describe('widenSchema', () => {
  test('is null when the schema lacks nothing', () => {
    expect(widenSchema(newer, newer)).toBeNull()
    expect(widenSchema(newer, older)).toBeNull()
  })

  test('adds the enum values and message fields the schema lacks, at their numbers', () => {
    expect(fields(widened, 'Kind')).toEqual(['CARD=1', 'BADGE=2', 'CHIP=3'])
    expect(fields(widened, 'Item')).toEqual(['id=1', 'kind=2', 'at=3', 'name=4', 'shape=5'])
  })

  test('skips a value whose number the schema uses under another name', () => {
    const taken = parseSchema('enum Kind { CARD = 1; PILL = 2; }')
    expect(fields(expectDefined(widenSchema(taken, newer)), 'Kind')).toEqual([
      'CARD=1',
      'PILL=2',
      'CHIP=3'
    ])
  })

  test('keeps every type where it was and adds the ones it lacks after them', () => {
    expect(widened.definitions.map((definition) => definition.name)).toEqual([
      'Kind',
      'Point',
      'Item',
      'Shape'
    ])
  })

  test('leaves the schema it widens unchanged', () => {
    widenSchema(older, newer)
    expect(fields(older, 'Kind')).toEqual(['CARD=1'])
    expect(older.definitions).toHaveLength(3)
  })

  test('reads what the older schema wrote', () => {
    const value = { id: 7, kind: 'CARD', at: { x: 1, y: 2 } }
    const bytes = (compileSchema(older).encodeItem as (value: RuntimeMessage) => Uint8Array)(value)
    const decode = compileSchema(widened).decodeItem as (bytes: Uint8Array) => RuntimeMessage
    expect(decode(bytes)).toEqual(value)
  })

  test('keeps a struct as the schema declares it, so a field only the additions have is not written', () => {
    expect(fields(widened, 'Point')).toEqual(['x=1', 'y=2'])
    const codec = compileSchema(widened)
    const encode = codec.encodeItem as (value: RuntimeMessage) => Uint8Array
    const decode = codec.decodeItem as (bytes: Uint8Array) => RuntimeMessage
    expect(decode(encode({ id: 1, at: { x: 1, y: 2, z: 3 } }))).toEqual({
      id: 1,
      at: { x: 1, y: 2 }
    })
  })
})
