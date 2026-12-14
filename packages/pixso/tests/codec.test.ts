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
)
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
  const result = await readPixsoArchive(zipSync(await fixture()))
  expect(result.message).toEqual({
    kind: 7,
    name: 'A',
    data: new Uint8Array([0, 255, 17]),
    child: { kind: 99 }
  })
  expect(result.members.get('opaque.png')).toEqual(media)
  expect(result.documentMember).toBe('native file.pix')
})

test('model: multiple read, edit and write transitions preserve expected values and opaque members', async () => {
  let bytes: Uint8Array = zipSync(await fixture()),
    expected = {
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
    const doc = await readPixsoArchive(bytes)
    expect(doc.message).toEqual(expected)
    expect(doc.schemaBytes).toEqual(schemaBytes)
    doc.message.name = command.name
    doc.message.kind = command.kind
    expected = { ...expected, ...command }
    bytes = await writePixsoArchive(doc)
    const observed = await readPixsoArchive(bytes)
    expect(observed.message).toEqual(expected)
    expect(observed.members.get('opaque.png')).toEqual(media)
    expect(observed.members.get('VERSION')).toEqual(version)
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
  )
  const doc = await readPixsoArchive(zipSync(archive))
  expect(doc.version.kiwi_version).toBe('v10.04')
  expect(doc.message).toEqual({ kind: 'NEW', name: 'A', children: [{ kind: 99 }] })
  doc.message.name = 'Edited'
  const reopened = await readPixsoArchive(await writePixsoArchive(doc))
  expect(reopened.message).toEqual({ kind: 'NEW', name: 'Edited', children: [{ kind: 99 }] })
  expect(reopened.schemaBytes).toEqual(archive['pixso.binary'])
  expect(reopened.members).toEqual(doc.members)
})

test('rejects unsupported or inconsistent versions, including mismatched supported versions', async () => {
  const archive = await fixture()
  const doc = await readPixsoArchive(zipSync(archive))
  const version = { ...doc.version, kiwi_version: 'v10.03' }
  const VERSION = new TextEncoder().encode(JSON.stringify(version))
  await expect(readPixsoArchive(zipSync({ ...archive, VERSION }))).rejects.toThrow('Unsupported')
  await expect(
    writePixsoArchive({ ...doc, version, members: new Map(doc.members).set('VERSION', VERSION) })
  ).rejects.toThrow('VERSION')
  await expect(
    writePixsoArchive({ ...doc, version: { ...doc.version, kiwi_version: 'v10.04' } })
  ).rejects.toThrow('VERSION')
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
  await expect(readPixsoArchive(zipSync({ ...good, '../other.png': media }))).rejects.toThrow(
    'Invalid or duplicate'
  )
  await expect(
    readPixsoArchive(zipSync({ ...good, VERSION: new TextEncoder().encode('{}') }))
  ).rejects.toThrow()
  const { VERSION: _version, ...missing } = good
  await expect(readPixsoArchive(zipSync(missing))).rejects.toThrow('Expected VERSION')
})

test('refuses known numeric enum codes and invalid numeric values on write', async () => {
  const doc = await readPixsoArchive(zipSync(await fixture()))
  for (const invalid of [1, -1, 1.5, Number.NaN, 4294967296]) {
    doc.message.kind = invalid
    await expect(writePixsoArchive(doc)).rejects.toThrow('Invalid value')
  }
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
  expect(result['pixso.binary']).toEqual(new Uint8Array(original['pixso.binary']))
})
