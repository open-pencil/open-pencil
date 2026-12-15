import { describe, expect, test } from 'bun:test'

import {
  ByteBuffer,
  compileSchema,
  compileSchemaTables,
  parseSchema,
  TYPE,
  type RuntimeMessage
} from '../src/schema-runtime'

const schema = parseSchema(`
package Example;

enum Kind {
  CARD = 1;
  BADGE = 2;
}

struct Point {
  float x;
  float y;
}

message Item {
  uint id = 1;
  Kind kind = 2;
  Point[] outline = 3;
  string note = 4;
  byte[] payload = 5;
  int64 stamp = 6;
  Item[] children = 7;
  bool old = 8 [deprecated];
}

message Document {
  Item[] items = 1;
  Kind[] kinds = 2;
}
`)

const document: RuntimeMessage = {
  items: [
    {
      id: 1,
      kind: 'CARD',
      outline: [
        { x: 1, y: 2 },
        { x: 0, y: -3.5 }
      ],
      note: 'first',
      payload: new Uint8Array([7, 8, 9]),
      stamp: 12345678901234n,
      children: [{ id: 3, note: 'nested', children: [{ id: 4, kind: 'BADGE' }] }]
    },
    { id: 2, note: 'second' }
  ],
  kinds: ['BADGE', 'CARD']
}

function encodedDocument(): Uint8Array {
  const encode = compileSchema(schema).encodeDocument as (message: RuntimeMessage) => Uint8Array
  return encode(document)
}

describe('compiled schema tables', () => {
  test('preserves unknown enum codes only in tables that opt in', () => {
    const defaults = compileSchemaTables(schema)
    const tables = compileSchemaTables(schema, undefined, { preserveUnknownEnums: true })
    const item = new Uint8Array([2, 7, 0])
    expect(defaults.decode(defaults.definition('Item'), new ByteBuffer(item)).kind).toBeUndefined()
    expect(() =>
      defaults.encode(defaults.definition('Item'), { kind: 7 }, new ByteBuffer())
    ).toThrow('Invalid value')

    const root = tables.definition('Document')
    const wire = new Uint8Array([1, 1, 2, 7, 0, 2, 3, 1, 0, 255, 255, 255, 255, 15, 0])
    const decoded = tables.decode(root, new ByteBuffer(wire))
    expect<unknown>(decoded).toEqual({ items: [{ kind: 7 }], kinds: ['CARD', 0, 0xffffffff] })
    const encoded = new ByteBuffer()
    tables.encode(root, decoded, encoded)
    expect(encoded.toUint8Array()).toEqual(wire)
  })

  test('writes any uint32 enum code when opted in and reads known codes by name', () => {
    const tables = compileSchemaTables(schema, undefined, { preserveUnknownEnums: true })
    const item = tables.definition('Item')
    const buffer = new ByteBuffer()
    tables.encode(item, { kind: 1 }, buffer)
    expect(tables.decode(item, buffer).kind).toBe('CARD')
    for (const kind of [-0, -1, 1.5, Number.NaN, Infinity, 0x100000000]) {
      expect(() => tables.encode(tables.definition('Item'), { kind }, new ByteBuffer())).toThrow(
        'Invalid value'
      )
    }
  })

  test('rejects an impossible array count before reading or skipping its elements', () => {
    const tables = compileSchemaTables(schema)
    for (const field of tables.definition('Document').fields) {
      for (const operation of ['read', 'skip'] as const) {
        const buffer = new ByteBuffer(new Uint8Array([2, 0]))
        expect(() => tables[operation](field, buffer)).toThrow('invalid message')
        expect(buffer.offset).toBe(1)
      }
    }
  })

  test('bounds arrays of empty structs even when nested, on read, skip and write', () => {
    const tables = compileSchemaTables(
      parseSchema(`
        struct Empty {}
        struct Nested { Empty inner; }
        message Lists { Empty[] direct = 1; Nested[] nested = 2; }
      `)
    )
    for (const field of tables.definition('Lists').fields) {
      const values = Array.from({ length: 65_536 }, () => ({ inner: {} }))
      const buffer = new ByteBuffer()
      tables.write(field, values, buffer)
      expect(buffer.toUint8Array()).toEqual(new Uint8Array([128, 128, 4]))
      expect(tables.read(field, buffer)).toHaveLength(65_536)
      const small = new ByteBuffer(new Uint8Array([3]))
      tables.skip(field, small)
      expect(small.offset).toBe(1)
      for (const operation of ['read', 'skip'] as const) {
        for (const bytes of [[129, 128, 4], [128]]) {
          const input = new ByteBuffer(new Uint8Array(bytes))
          expect(() => tables[operation](field, input)).toThrow('invalid message')
        }
      }
      values.push({ inner: {} })
      expect(() => tables.write(field, values, new ByteBuffer())).toThrow('invalid message')
    }
  })

  test('allows larger arrays of structs that consume bytes, including an array length', () => {
    const tables = compileSchemaTables(
      parseSchema('struct Empty {} struct Row { Empty[] data; } message Rows { Row[] rows = 1; }')
    )
    const field = tables.definition('Rows').fields[0]
    const wire = new ByteBuffer()
    tables.write(
      field,
      Array.from({ length: 65_537 }, () => ({ data: [] })),
      wire
    )
    expect(tables.read(field, new ByteBuffer(wire.toUint8Array()))).toHaveLength(65_537)
    tables.skip(field, wire)
    expect(wire.offset).toBe(wire.length)
  })

  test('resolves every field to a type code and its definition', () => {
    const tables = compileSchemaTables(schema)
    const item = tables.definition('Item')

    expect(item.fields.map((field) => field.type)).toEqual([
      TYPE.UINT,
      TYPE.ENUM,
      TYPE.STRUCT,
      TYPE.STRING,
      TYPE.BYTE,
      TYPE.INT64,
      TYPE.MESSAGE,
      TYPE.BOOL
    ])
    expect(item.byId[2]?.definition?.name).toBe('Kind')
    expect(item.byId[7]?.definition).toBe(item)
    expect(item.byId[9]).toBeUndefined()
    expect(tables.definition('Kind').names[2]).toBe('BADGE')
    expect(() => tables.definition('Missing')).toThrow('Invalid type "Missing"')
  })

  test('skipping a field lands where reading it does, for every field kind', () => {
    const tables = compileSchemaTables(schema)
    const bytes = encodedDocument()
    const reading = new ByteBuffer(bytes)
    const skipping = new ByteBuffer(bytes)
    const message = tables.definition('Document')

    for (let id = reading.readVarUint(); id !== 0; id = reading.readVarUint()) {
      expect(skipping.readVarUint()).toBe(id)
      const field = message.byId[id]
      if (!field) throw new Error(`Unknown field ${id}`)
      tables.read(field, reading)
      tables.skip(field, skipping)
      expect(skipping.offset).toBe(reading.offset)
    }
    expect(skipping.readVarUint()).toBe(0)
    expect(reading.offset).toBe(bytes.length)
  })

  test('decodes through the tables what the codec encoded', () => {
    const tables = compileSchemaTables(schema)
    const decoded = tables.decode(tables.definition('Document'), new ByteBuffer(encodedDocument()))

    expect<unknown>(decoded).toEqual(document)
  })

  test("writes a message's fields in the schema's order and only those the schema has", () => {
    const tables = compileSchemaTables(schema)
    const bytes = new ByteBuffer()
    tables.encode(tables.definition('Item'), { extra: 9, note: 'a', old: true, id: 5 }, bytes)

    expect([...bytes.toUint8Array()]).toEqual([1, 5, 4, 97, 0, 0])
  })

  test('writes the fields a message inherits or holds without enumerating them', () => {
    const tables = compileSchemaTables(schema)
    const item = tables.definition('Item')
    const inherited = new ByteBuffer()
    const hidden = new ByteBuffer()
    const message: RuntimeMessage = { note: 'a' }
    Reflect.defineProperty(message, 'id', { value: 5, enumerable: false })

    tables.encode(item, Object.create({ id: 5, note: 'a' }) as RuntimeMessage, inherited)
    tables.encode(item, message, hidden)

    expect([...inherited.toUint8Array()]).toEqual([1, 5, 4, 97, 0, 0])
    expect([...hidden.toUint8Array()]).toEqual([1, 5, 4, 97, 0, 0])
  })

  test('rejects a field ID the definition does not use', () => {
    const tables = compileSchemaTables(schema)
    const bytes = new ByteBuffer()
    bytes.writeVarUint(9)

    expect(() => tables.decode(tables.definition('Item'), bytes)).toThrow(
      'Attempted to parse invalid message'
    )
  })
})
