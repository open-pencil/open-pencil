import { expect, test } from 'bun:test'

import { unzipSync, zipSync } from 'fflate'

import { loadFigDataCompressor } from '@open-pencil/kiwi/fig/container'
import { encodeBinarySchema, parseSchema } from '@open-pencil/kiwi/schema-runtime'
import { readPixsoArchive, writePixsoArchive } from '@open-pencil/pixso'

// Independent wire fixture: field tags 1=enum, 2=string, 3=byte array,
// 4=nested message; nested field 1=enum. Values 7 and 99 are intentionally unknown.
const schemaBytes = encodeBinarySchema(
  parseSchema(`
  enum Kind { KNOWN = 1; }
  message Child { Kind kind = 1; }
  message PixsoMsg { Kind kind = 1; string name = 2; byte[] data = 3; Child child = 4; }
`)
).slice()
const payload = new Uint8Array([1, 7, 2, 65, 0, 3, 3, 0, 255, 17, 4, 1, 99, 0, 0])
const version = new TextEncoder().encode('{"app_version":"v3.0.6.10","kiwi_version":"v10.01"}')
const prefix = new Uint8Array([
  112, 105, 120, 115, 111, 45, 107, 119, 0, 2, 13, 99, 111, 109, 112, 114, 101, 115, 115, 58, 122,
  115, 116, 100
])
const media = new Uint8Array([5, 7, 9, 0, 255])
async function fixture(data = payload) {
  const compressed = (await loadFigDataCompressor())(data)
  const native = new Uint8Array(prefix.length + compressed.length)
  native.set(prefix)
  native.set(compressed, prefix.length)
  return {
    VERSION: version,
    'pixso.binary': schemaBytes,
    'native file.pix': native,
    'opaque.png': media
  }
}

test('decodes independent wire bytes, including unknown wire enums and byte arrays', async () => {
  const files = await fixture()
  const result = await readPixsoArchive(zipSync(files))
  expect(result.message).toEqual({
    kind: 7,
    name: 'A',
    data: new Uint8Array([0, 255, 17]),
    child: { kind: 99 }
  })
  expect(result.files).toEqual(files)
})

test('model: multiple read, edit and write transitions preserve expected values and opaque members', async () => {
  const original = await readPixsoArchive(zipSync(await fixture()))
  let doc = original
  let expected = {
    kind: 7 as string | number,
    name: 'A',
    data: new Uint8Array([0, 255, 17]),
    child: { kind: 99 }
  }
  const commands = [
    { name: 'Б', kind: 'KNOWN' },
    { name: '', kind: 4294967295 },
    { name: '🙂', kind: 7 },
    { name: 'final', kind: 42 }
  ]
  for (const command of commands) {
    expect(doc.message).toEqual(expected)
    doc.message.name = command.name
    doc.message.kind = command.kind
    expected = { ...expected, ...command }
    doc = await readPixsoArchive(await writePixsoArchive(doc))
    expect(doc.message).toEqual(expected)
    expect(doc.files.VERSION).toEqual(original.files.VERSION)
    expect(doc.files['opaque.png']).toEqual(media)
    expect(doc.files['pixso.binary']).toEqual(schemaBytes)
  }
})

test('uses the v10.04 archive schema, retaining new fields and unknown enum codes after edits', async () => {
  const archive = await fixture(new Uint8Array([1, 7, 2, 65, 0, 5, 1, 1, 99, 0, 0]))
  archive.VERSION = new TextEncoder().encode('{"app_version":"v3.0.10.1","kiwi_version":"v10.04"}')
  archive['pixso.binary'] = encodeBinarySchema(
    parseSchema(`
      enum Kind { KNOWN = 1; NEW = 7; }
      message Child { Kind kind = 1; }
      message PixsoMsg { Kind kind = 1; string name = 2; Child[] children = 5; }
    `)
  ).slice()
  const doc = await readPixsoArchive(zipSync(archive))
  expect(doc.message).toEqual({ kind: 'NEW', name: 'A', children: [{ kind: 99 }] })
  doc.message.name = 'Edited'
  const reopened = await readPixsoArchive(await writePixsoArchive(doc))
  expect(reopened.message).toEqual({ kind: 'NEW', name: 'Edited', children: [{ kind: 99 }] })
  expect(reopened.files['pixso.binary']).toEqual(archive['pixso.binary'])
  expect(reopened.files.VERSION).toEqual(archive.VERSION)
})

test('rejects unsupported VERSION on read and write', async () => {
  const files = await fixture()
  files.VERSION = new TextEncoder().encode('{"app_version":"1","kiwi_version":"v10.03"}')
  await expect(readPixsoArchive(zipSync(files))).rejects.toThrow('Unsupported')
  await expect(writePixsoArchive({ files, message: {} })).rejects.toThrow('Unsupported')
})

test('rejects trailing payload bytes and wrong headers, missing or ambiguous members', async () => {
  const trailing = await fixture(new Uint8Array([...payload, 0]))
  await expect(readPixsoArchive(zipSync(trailing))).rejects.toThrow('Unread Pixso message bytes')
  const good = await fixture()
  await expect(
    readPixsoArchive(zipSync({ ...good, 'second.pix': good['native file.pix'] }))
  ).rejects.toThrow('exactly one')
  await expect(
    readPixsoArchive(zipSync({ ...good, 'native file.pix': new Uint8Array([1, 2, 3]) }))
  ).rejects.toThrow('native header')
  await expect(
    readPixsoArchive(zipSync({ ...good, VERSION: new TextEncoder().encode('{}') }))
  ).rejects.toThrow()
  const { VERSION, 'pixso.binary': schema, ...rest } = good
  await expect(readPixsoArchive(zipSync({ ...rest, 'pixso.binary': schema }))).rejects.toThrow(
    'Expected VERSION'
  )
  await expect(readPixsoArchive(zipSync({ ...rest, VERSION }))).rejects.toThrow(
    'Expected pixso.binary'
  )
})

test('rejects a native prefix followed by an uncompressed message', async () => {
  const archive = await fixture()
  archive['native file.pix'] = new Uint8Array([...prefix, ...payload])
  await expect(readPixsoArchive(zipSync(archive))).rejects.toThrow('native header')
})

test('requires a normalized, unambiguous schema with a PixsoMsg message', async () => {
  const archive = await fixture()
  const doc = await readPixsoArchive(zipSync(archive))
  const schema = parseSchema('message PixsoMsg { uint id = 1; }')
  for (const invalid of [
    new Uint8Array([...schemaBytes, 0]),
    encodeBinarySchema(parseSchema('message schemaInfo {} message PixsoMsg {}')),
    encodeBinarySchema(parseSchema('struct PixsoMsg { uint id; }')),
    encodeBinarySchema({ ...schema, definitions: [...schema.definitions, ...schema.definitions] })
  ]) {
    await expect(
      readPixsoArchive(zipSync({ ...archive, 'pixso.binary': invalid }))
    ).rejects.toThrow()
    await expect(
      writePixsoArchive({ ...doc, files: { ...archive, 'pixso.binary': invalid.slice() } })
    ).rejects.toThrow()
  }
})

test('snapshots the schema, VERSION and media before compression loads', async () => {
  const doc = await readPixsoArchive(zipSync(await fixture()))
  doc.files.VERSION = Buffer.from(version)
  doc.files['opaque.png'] = Buffer.from([0, ...media]).subarray(1)
  doc.files['pixso.binary'] = Buffer.from(schemaBytes)
  const writing = writePixsoArchive(doc)
  for (const bytes of Object.values(doc.files)) bytes.fill(0)
  doc.files['late.pix'] = media
  doc.message.kind = 42
  const reopened = await readPixsoArchive(await writing)
  expect(reopened.message.kind).toBe(7)
  expect(reopened.files['pixso.binary']).toEqual(schemaBytes)
  expect(reopened.files.VERSION).toEqual(version)
  expect(reopened.files['opaque.png']).toEqual(media)
})

test('only replaces the document, preserving folders, colons and the original files', async () => {
  const { 'native file.pix': native, ...other } = await fixture()
  const files = {
    ...other,
    'Login: v2.pix': native,
    'images/': new Uint8Array(),
    'images/a.png': media
  }
  const doc = await readPixsoArchive(zipSync(files))
  doc.message.kind = 1
  const reopened = await readPixsoArchive(await writePixsoArchive(doc))
  expect(reopened.message.kind).toBe('KNOWN')
  expect(doc.files).toEqual(files)
  expect(reopened.files['Login: v2.pix']).not.toEqual(native)
  expect(reopened.files['images/']).toEqual(files['images/'])
  expect(reopened.files['images/a.png']).toEqual(media)
  doc.files['second.pix'] = native
  await expect(writePixsoArchive(doc)).rejects.toThrow('exactly one')
})

test('checks unpacked size before allocating a ZIP member', async () => {
  for (const level of [0, 6] as const) {
    const bytes = zipSync({ image: media }, { level })
    // One central directory record precedes the 22-byte end record. Its size field is at +24.
    const directory = bytes.length - 22 - 46 - 'image'.length
    new DataView(bytes.buffer).setUint32(directory + 24, 512 * 1024 * 1024 + 1, true)
    await expect(readPixsoArchive(bytes)).rejects.toThrow(
      level === 0 ? 'stored member size' : 'limit'
    )
  }
})

test('refuses to write more members than a ZIP archive can count', async () => {
  const doc = await readPixsoArchive(zipSync(await fixture()))
  const spare = 65_535 - Object.keys(doc.files).length
  for (let i = 0; i < spare; i++) doc.files[`empty-${i}`] = new Uint8Array()
  const reopened = await readPixsoArchive(await writePixsoArchive(doc))
  expect(Object.keys(reopened.files)).toHaveLength(65_535)
  doc.files['one-more'] = new Uint8Array()
  await expect(writePixsoArchive(doc)).rejects.toThrow('too many members')
})

test('roundtrip retains all unrelated archive entries', async () => {
  const original = await fixture()
  const document = await readPixsoArchive(zipSync(original))
  const written = await writePixsoArchive(document)
  expect(await writePixsoArchive(document)).toEqual(written)
  const result = unzipSync(written)
  expect(Object.keys(result).sort()).toEqual(Object.keys(original).sort())
  expect(result['opaque.png']).toEqual(original['opaque.png'])
  expect(result.VERSION).toEqual(original.VERSION)
  expect(result['pixso.binary']).toEqual(original['pixso.binary'])
})
